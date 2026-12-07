import * as A from "@kumibase/attendance-domain";
import { eachDate } from "@kumibase/datetime";
import { requireVersion, recordChanges, type Actor } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import type { AttendanceDeps } from "./attendance.ts";
import type { AttendanceUnitOfWork } from "./ports.ts";

export async function guardProtectionPeriods(
  tx: AttendanceUnitOfWork,
  actor: Actor,
  employeeId: P.EmployeeId,
  ranges: readonly { start: string; end: string }[],
) {
  const tenant = actor.membership.tenantId,
    employment = await tx.employmentHistories.findByEmployee(tenant, employeeId);
  if (!employment) throw new P.ConflictError("employment_not_configured");
  const rules = new Map<string, A.WorkRule>(),
    guarded = new Set<string>();
  for (const range of ranges)
    for (const raw of eachDate(range.start, range.end)) {
      const date = P.CalendarDate.of(raw),
        term = employment.termsOn(date);
      if (!term) throw new P.ConflictError("employment_not_configured");
      let rule = rules.get(term.workplaceId.value);
      if (!rule) {
        rule = (await tx.workRules.findByWorkplace(tenant, term.workplaceId)) ?? undefined;
        if (!rule) throw new P.ConflictError("work_rule_not_configured");
        rules.set(term.workplaceId.value, rule);
      }
      const month = rule.payrollMonthOf(date);
      if (!month) throw new P.ConflictError("work_rule_not_effective");
      const key = `${term.workplaceId.value}:${month.value}`;
      if (guarded.has(key)) continue;
      if (guarded.size >= 36) throw new P.ValidationError("work_protection_period_limit");
      guarded.add(key);
      // The same commit also compares the tenant revision. A concurrent closing advances it,
      // so future months do not need artificial open-period rows or dozens of staged writes.
      const closing = await tx.closingPeriods.find(tenant, term.workplaceId, month);
      closing?.ensureOpen();
    }
}
export function createWorkProtectionService(deps: AttendanceDeps) {
  const authorize = (actor: Actor, id: P.EmployeeId, manage = false) => {
    if (manage) actor.membership.authorize("personnel.manage");
    else if (!actor.membership.employeeId?.equals(id)) actor.membership.authorize("personnel.view");
    else actor.membership.authorize("attendance.view", { employeeId: id });
  };
  const dto = (id: P.EmployeeId, r: A.WorkProtectionRecord | null) => ({
    employeeId: id.value,
    version: r?.version ?? null,
    recordedAt: r?.recordedAt.value ?? null,
    conditions: r ? { ...r.conditions, restrictions: r.conditions.restrictions.map((item) => ({ ...item })) } : null,
    maternityPeriod: r?.conditions.maternity ? A.maternityPeriod(r.conditions.maternity) : null,
  });
  return {
    async get(actor: Actor, rawId: string) {
      const id = P.EmployeeId.of(rawId);
      authorize(actor, id);
      const tx = deps.uow.begin(),
        tenant = actor.membership.tenantId;
      if (!(await tx.employees.findById(tenant, id))) throw new P.NotFoundError("employee_not_found");
      return dto(id, await tx.workProtections.latest(tenant, id));
    },
    async save(
      actor: Actor,
      rawId: string,
      input: { expectedVersion: number | null; conditions: A.WorkProtectionConditions },
    ) {
      const id = P.EmployeeId.of(rawId);
      authorize(actor, id, true);
      const tx = deps.uow.begin(),
        tenant = actor.membership.tenantId,
        revision = await tx.revision.read(tenant);
      const employee = await tx.employees.findById(tenant, id);
      if (!employee) throw new P.NotFoundError("employee_not_found");
      const previous = await tx.workProtections.latest(tenant, id);
      requireVersion(previous?.version, input.expectedVersion);
      const conditions = A.workProtectionConditions(input.conditions),
        now = P.Timestamp.of(deps.clock.now());
      const today = deps.time.dateAt(now.value, "Asia/Tokyo");
      if (
        conditions.restrictions.some(
          (r) => r.requestedOn > today || (r.childBirthDate !== null && r.childBirthDate > today),
        ) ||
        (conditions.maternity?.requestedOn && conditions.maternity.requestedOn > today) ||
        (conditions.maternity?.medicalDate && conditions.maternity.medicalDate > today) ||
        (conditions.maternity?.birthDate && conditions.maternity.birthDate > today)
      )
        throw new P.ValidationError("work_protection_future_evidence");
      const previousRestrictions = previous?.conditions.restrictions ?? [];
      const changed = [...previousRestrictions, ...conditions.restrictions].filter(
        (r) =>
          !(
            previousRestrictions.some((old) => JSON.stringify(old) === JSON.stringify(r)) &&
            conditions.restrictions.some((next) => JSON.stringify(next) === JSON.stringify(r))
          ),
      );
      const maternityChanged =
        JSON.stringify(previous?.conditions.maternity ?? null) !== JSON.stringify(conditions.maternity);
      const oldAbsences = await tx.absences.listByEmployee(tenant, id);
      const previousAbsence =
        maternityChanged && previous?.maternityAbsenceId
          ? oldAbsences.find((a) => a.id.equals(previous.maternityAbsenceId!))
          : null;
      const statutoryPlan = conditions.maternity ? A.maternityPeriod(conditions.maternity) : null;
      const maternityPlan = statutoryPlan?.start
        ? {
            ...statutoryPlan,
            start: statutoryPlan.start < employee.hireDate.value ? employee.hireDate.value : statutoryPlan.start,
            end:
              employee.retireDate && employee.retireDate.value < statutoryPlan.end
                ? employee.retireDate.value
                : statutoryPlan.end,
          }
        : statutoryPlan;
      const maternityRanges: { start: string; end: string }[] = [];
      if (maternityChanged) {
        const old = previousAbsence?.isActive ? previousAbsence : null;
        const plan = maternityPlan?.start && maternityPlan.start <= maternityPlan.end ? maternityPlan : null;
        const sameTreatment =
          old &&
          conditions.maternity &&
          old.policy.paid === conditions.maternity.paid &&
          old.policy.contractTreatment === conditions.maternity.contractTreatment;
        if (sameTreatment && plan) {
          const start = old.start.value < plan.start! ? old.start.value : plan.start!,
            end = old.end.value > plan.end ? old.end.value : plan.end;
          let open: string | null = null;
          for (const raw of eachDate(start, end)) {
            const coverageChanged =
              (old.start.value <= raw && raw <= old.end.value) !== (plan.start! <= raw && raw <= plan.end);
            if (coverageChanged && open === null) open = raw;
            if (!coverageChanged && open !== null) {
              maternityRanges.push({ start: open, end: P.CalendarDate.of(raw).plusDays(-1).value });
              open = null;
            }
          }
          if (open !== null) maternityRanges.push({ start: open, end });
        } else {
          if (old) maternityRanges.push({ start: old.start.value, end: old.end.value });
          if (plan?.start) maternityRanges.push({ start: plan.start, end: plan.end });
        }
      }
      const ranges = [...changed.map((r) => ({ start: r.start, end: r.end })), ...maternityRanges]
        .map((r) => ({
          start: r.start < employee.hireDate.value ? employee.hireDate.value : r.start,
          end: employee.retireDate && r.end > employee.retireDate.value ? employee.retireDate.value : r.end,
        }))
        .filter((r) => r.start <= r.end);
      await guardProtectionPeriods(tx, actor, id, ranges);
      const usages = await tx.leaveUsages.listByEmployee(tenant, id),
        requests = await tx.requests.listByEmployee(tenant, id);
      const noWorkRanges = [
        ...conditions.restrictions.filter((r) => r.kind === "no_work"),
        ...(maternityPlan?.start ? [{ start: maternityPlan.start, end: maternityPlan.end }] : []),
      ];
      const blocked = (date: string) => noWorkRanges.some((r) => r.start <= date && r.end >= date);
      if (
        usages.some((u) => u.isActive && blocked(u.date.value)) ||
        requests.some((r) => r.status.value === "pending" && r.payload.leave && blocked(r.payload.date.value))
      )
        throw new P.ConflictError("absence_leave_overlap");
      let maternityAbsenceId = previous?.maternityAbsenceId ?? null;
      if (maternityChanged) {
        if (previousAbsence?.isActive) {
          previousAbsence.cancel(now);
          tx.absences.saveCancellation(previousAbsence);
          recordChanges(tx, actor, previousAbsence);
        }
        maternityAbsenceId = null;
        if (maternityPlan?.start && maternityPlan.start <= maternityPlan.end && conditions.maternity) {
          if (
            oldAbsences.some(
              (a) =>
                a.isActive &&
                a.id.value !== previousAbsence?.id.value &&
                a.start.value <= maternityPlan.end &&
                a.end.value >= maternityPlan.start!,
            )
          )
            throw new P.ConflictError("overlapping_absence");
          const absence = A.AbsenceRecord.record({
            id: A.AbsenceRecordId.of(deps.ids.next()),
            tenantId: tenant,
            employeeId: id,
            start: P.CalendarDate.of(maternityPlan.start),
            end: P.CalendarDate.of(maternityPlan.end),
            unit: "day",
            secondsPerDay: null,
            policy: {
              kind: "maternity",
              attendanceTreatment: "deemed",
              paid: conditions.maternity.paid,
              contractTreatment: conditions.maternity.contractTreatment,
              reference: conditions.reference + " / 労働基準法65条・39条10項",
              effectiveFrom: P.CalendarDate.of(maternityPlan.start),
              effectiveTo: P.CalendarDate.of(maternityPlan.end),
            },
            reviewedBy: actor.userId,
            reviewedAt: now,
          });
          tx.absences.add(absence);
          recordChanges(tx, actor, absence);
          maternityAbsenceId = absence.id;
        }
      }
      const record: A.WorkProtectionRecord = {
        tenantId: tenant,
        employeeId: id,
        version: (previous?.version ?? 0) + 1,
        conditions,
        maternityAbsenceId,
        recordedBy: actor.userId,
        recordedAt: now,
      };
      tx.workProtections.add(record);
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
            type: P.AuditAction.of("employee.work_protection"),
            subject: P.AuditSubject.ref("employee", id),
            occurredAt: now,
            data: P.AuditData.of({ conditionsVersion: record.version, recordHash: digest }),
          },
          actor.auditContext,
        ),
      );
      tx.revision.expect(tenant, revision);
      await tx.commit();
      return dto(id, record);
    },
  };
}
