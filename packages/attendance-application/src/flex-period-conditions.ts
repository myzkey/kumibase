import * as A from "@kumibase/attendance-domain";
import { eachDate } from "@kumibase/datetime";
import { requireVersion, type Actor } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import type { AttendanceDeps } from "./attendance.ts";
import { guardOpenPeriod } from "./closing-guard.ts";
import { flexAbsenceConditions } from "./flex-absence-conditions.ts";
import type { ReportInput } from "./operations.ts";
import { workplaceEmploymentPeriods } from "./workplace-employment-periods.ts";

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
    const employment = await tx.employmentHistories.findByEmployee(tenant, employeeId);
    const owned = employment
      ? workplaceEmploymentPeriods(employee, employment, workplaceId).filter(
          (span) => span.start <= period.end.value && span.end >= period.start.value,
        )
      : [];
    if (owned.length !== 1) throw new P.ConflictError("workplace_multiple_segments_require_review");
    const span = owned[0]!;
    const reference = P.CalendarDate.of(span.start > period.start.value ? span.start : period.start.value);
    const assigned = assignment?.termsOn(reference),
      system = assigned ? await tx.workSystems.findById(tenant, assigned.workSystemId) : null;
    const definition = system?.definitionOn(reference);
    if (definition?.kind.value !== "flex") throw new P.ValidationError("flex_forecast_not_flex");
    A.requireOperationalWorkplace(workplace);
    A.requireOperationalRule(terms);
    A.requireOperationalSystem(definition);
    const assignmentStart = assignment!.history.entries.findLast(
      (entry) => !entry.effectiveFrom.isAfter(reference),
    )!.effectiveFrom;
    const systemStart = system!.history.entries.findLast(
      (entry) => !entry.effectiveFrom.isAfter(reference),
    )!.effectiveFrom;
    const fallback = A.PayrollMonth.containing(
      assignmentStart.isAfter(systemStart) ? assignmentStart : systemStart,
      terms.closingDay,
    ).period(terms.closingDay).start;
    const window = A.flexSettlementWindow(
      definition.flex!,
      month,
      terms.closingDay,
      fallback,
      P.CalendarDate.of(span.start),
      span.end === "9999-12-31" ? null : P.CalendarDate.of(span.end),
    );
    const baseContract = window.contractContribution;
    const calendar = await tx.holidayCalendars.findByWorkplace(tenant, workplaceId);
    if (!calendar || !rule) throw new P.ConflictError("calendar_not_configured");
    const workCalendar = new A.WorkCalendar(
      rule,
      calendar,
      await tx.calendarOverrides.listByWorkplace(tenant, workplaceId, period.start, period.end),
      deps.holidays,
    );
    const absences = await tx.absences.listByEmployee(tenant, employeeId);
    // An unreviewed absence must remain visible as a review requirement, but must not prevent opening the correction form.
    let defaultContract = baseContract;
    if (
      absences.every(
        (absence) =>
          !absence.isActive ||
          absence.end.value < period.start.value ||
          absence.start.value > period.end.value ||
          absence.policy.contractTreatment != null,
      )
    ) {
      defaultContract = flexAbsenceConditions(
        baseContract,
        null,
        eachDate(period.start.value, period.end.value).map((date) => {
          const day = workCalendar.dayOn(P.CalendarDate.of(date));
          if (!day) throw new P.ConflictError("calendar_not_configured");
          return {
            date,
            standardDaySeconds: definition.flex!.standardDaySeconds!.seconds,
            legalHoliday: day.legalHoliday,
            scheduledHoliday: day.scheduledHoliday,
            employed: date >= span.start && date <= span.end,
          };
        }),
        absences,
      ).contractSeconds;
    }
    const current = await tx.flexPeriodConditions.find(tenant, employeeId, workplaceId, month.value);
    return { tx, tenant, employeeId, workplaceId, month, period, definition, current, revision, defaultContract };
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
      contractSeconds: state.defaultContract,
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
      if (conditions) {
        const suspended = (date: string) => A.flexSegmentOn(conditions, date)?.suspended ?? false;
        const usages = await tx.leaveUsages.listByEmployee(tenant, employeeId);
        const requests = await tx.requests.listByEmployee(tenant, employeeId);
        if (
          usages.some((u) => u.isActive && suspended(u.date.value)) ||
          requests.some((r) => r.status.value === "pending" && r.payload.leave && suspended(r.payload.date.value))
        )
          throw new P.ConflictError("absence_leave_overlap");
      }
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
