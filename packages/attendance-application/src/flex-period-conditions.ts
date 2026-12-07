import * as A from "@kumibase/attendance-domain";
import { eachDate } from "@kumibase/datetime";
import { requireVersion, type Actor } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import type { AttendanceDeps } from "./attendance.ts";
import { guardOpenPeriod } from "./closing-guard.ts";
import type { ReportInput } from "./operations.ts";

export function createFlexPeriodConditionsService(deps: AttendanceDeps) {
  const load = async (actor: Actor, input: ReportInput) => {
    const employeeId = P.EmployeeId.of(input.employeeId),
      workplaceId = P.WorkplaceId.of(input.workplaceId);
    actor.membership.authorize("attendance.view", { employeeId });
    const tx = deps.uow.begin(),
      tenant = actor.membership.tenantId;
    const revision = await tx.revision.read(tenant);
    const employee = await tx.employees.findById(tenant, employeeId),
      workplace = await tx.workplaces.findById(tenant, workplaceId);
    if (!employee || !workplace) throw new P.NotFoundError("employee_not_found");
    const rule = await tx.workRules.findByWorkplace(tenant, workplaceId),
      month = A.PayrollMonth.of(input.month);
    const terms = rule?.termsOn(P.CalendarDate.of(`${month.value}-01`));
    if (!terms) throw new P.ConflictError("calendar_not_configured");
    const period = month.period(terms.closingDay),
      assignment = await tx.attendanceAssignments.findByEmployee(tenant, employeeId);
    const assigned = assignment?.termsOn(period.start),
      system = assigned ? await tx.workSystems.findById(tenant, assigned.workSystemId) : null;
    const definition = system?.definitionOn(period.start);
    if (definition?.kind.value !== "flex") throw new P.ValidationError("flex_forecast_not_flex");
    A.requireOperationalWorkplace(workplace);
    A.requireOperationalRule(terms);
    A.requireOperationalSystem(definition);
    A.requireFlexForecastPeriod(definition, {
      start: period.start.value,
      end: period.end.value,
      hireDate: employee.hireDate.value,
      retireDate: employee.retireDate?.value ?? null,
    });
    const employment = await tx.employmentHistories.findByEmployee(tenant, employeeId);
    if (
      eachDate(period.start.value, period.end.value).some(
        (date) => !employment?.termsOn(P.CalendarDate.of(date))?.workplaceId.equals(workplaceId),
      )
    )
      throw new P.ConflictError("workplace_change_requires_split");
    const current = await tx.flexPeriodConditions.find(tenant, employeeId, workplaceId, month.value);
    return { tx, tenant, employeeId, workplaceId, month, period, definition, current, revision };
  };
  const dto = (state: Awaited<ReturnType<typeof load>>) => ({
    employeeId: state.employeeId.value,
    workplaceId: state.workplaceId.value,
    month: state.month.value,
    version: state.current?.version ?? null,
    period: { start: state.period.start.value, end: state.period.end.value },
    conditions: state.current?.conditions
      ? { ...state.current.conditions, segments: state.current.conditions.segments.map((s) => ({ ...s })) }
      : null,
    defaults: {
      contractSeconds: state.definition.flex!.contractSeconds!.seconds,
      standardDaySeconds: state.definition.flex!.standardDaySeconds!.seconds,
    },
  });
  return {
    async get(actor: Actor, input: ReportInput) {
      return dto(await load(actor, input));
    },
    async save(
      actor: Actor,
      input: ReportInput & { expectedVersion: number | null; conditions: A.FlexPeriodConditions | null },
    ) {
      actor.membership.authorize("attendance.manage");
      const state = await load(actor, input),
        { tx, tenant, employeeId, workplaceId, month, period, current, revision } = state;
      requireVersion(current?.version, input.expectedVersion);
      const conditions = input.conditions === null ? null : A.flexPeriodConditions(input.conditions);
      if (conditions && (conditions.start !== period.start.value || conditions.end !== period.end.value))
        throw new P.ValidationError("invalid_flex_period_conditions");
      await guardOpenPeriod(tx, tenant, workplaceId, period.start, deps.ids);
      const version = (current?.version ?? 0) + 1,
        reviewedAt = P.Timestamp.of(deps.clock.now());
      tx.flexPeriodConditions.add({
        tenantId: tenant,
        employeeId,
        workplaceId,
        month: month.value,
        version,
        conditions,
        reviewedAt,
        reviewedBy: actor.userId,
      });
      const digest = [
        ...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(conditions)))),
      ]
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      tx.audit.append(
        P.auditRecordFromEvent(
          tenant,
          actor.userId,
          {
            type: P.AuditAction.of("employee.flex_conditions"),
            subject: P.AuditSubject.ref("employee", employeeId),
            occurredAt: reviewedAt,
            data: P.AuditData.of({ month: month.value, conditionsVersion: version, recordHash: digest }),
          },
          actor.auditContext,
        ),
      );
      tx.revision.expect(tenant, revision);
      await tx.commit();
      return dto({
        ...state,
        current: {
          tenantId: tenant,
          employeeId,
          workplaceId,
          month: month.value,
          version,
          conditions,
          reviewedAt,
          reviewedBy: actor.userId,
        },
      });
    },
  };
}
