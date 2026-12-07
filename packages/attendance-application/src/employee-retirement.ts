import * as A from "@kumibase/attendance-domain";
import { startOfLocalDay } from "@kumibase/datetime";
import { requireOtherEmployee, requireVersion, recordChanges, type Actor } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import type { AttendanceDeps } from "./attendance.ts";
/** Retirement is an explicit reviewed employment fact. Never discard subsequent work or booked leave. */
export function createEmployeeRetirementService(deps: AttendanceDeps) {
  return {
    async save(actor: Actor, id: string, input: { date: string; reference: string; expectedVersion: number }) {
      actor.membership.authorize("member.manage");
      const employeeId = P.EmployeeId.of(id);
      requireOtherEmployee(actor, employeeId);
      const tx = deps.uow.begin(),
        t = actor.membership.tenantId,
        revision = await tx.revision.read(t),
        employee = await tx.employees.findById(t, employeeId);
      if (!employee) throw new P.NotFoundError("employee_not_found");
      requireVersion(employee.version.value, input.expectedVersion);
      const date = P.CalendarDate.of(input.date),
        reference = A.Reason.of(input.reference).value,
        now = P.Timestamp.of(deps.clock.now());
      if (date.isBefore(employee.hireDate)) throw new P.ValidationError("retire_before_hire");
      const end = startOfLocalDay(date.plusDays(1).value, 32400);
      const punches = await tx.punches.listByEmployee(t, employeeId, P.Timestamp.of(end), P.Timestamp.of(253402300799));
      if (A.PunchLog.of(employeeId, punches).toEngine().length > 0)
        throw new P.ConflictError("retirement_future_records");
      if (
        (await tx.leaveUsages.listByEmployee(t, employeeId)).some(
          (usage) => usage.isActive && usage.date.isAfter(date),
        ) ||
        (await tx.requests.listByEmployee(t, employeeId)).some(
          (request) => request.status.value === "pending" && request.payload.date.isAfter(date),
        )
      )
        throw new P.ConflictError("retirement_future_records");
      const employment = await tx.employmentHistories.findByEmployee(t, employeeId),
        first = employee.retireDate?.isBefore(date) ? employee.retireDate : date;
      for (const raw of new Set(employment?.history.entries.map((entry) => entry.value.workplaceId.value) ?? [])) {
        const w = await tx.workplaces.findById(t, P.WorkplaceId.of(raw));
        if (!w) throw new P.NotFoundError("workplace_not_found");
        const rule = await tx.workRules.findByWorkplace(t, w.id),
          today = P.CalendarDate.of(deps.time.dateAt(now.value, w.timeZone.value)),
          terms = rule?.termsOn(first);
        if (!terms) continue;
        let from = A.PayrollMonth.containing(first, terms.closingDay);
        const assignment = await tx.attendanceAssignments.findByEmployee(t, employeeId),
          assigned = assignment?.termsOn(first),
          system = assigned ? await tx.workSystems.findById(t, assigned.workSystemId) : null,
          definition = system?.definitionOn(first);
        if (definition?.flex && definition.flex.settlementMonths.value > 1) {
          const fallback = A.PayrollMonth.containing(
            assignment!.history.entries[0]!.effectiveFrom,
            terms.closingDay,
          ).period(terms.closingDay).start;
          from = A.flexSettlementWindow(
            definition.flex,
            from,
            terms.closingDay,
            fallback,
            employee.hireDate,
            employee.retireDate,
          ).startMonth;
        }
        const to = A.PayrollMonth.containing(today, terms.closingDay),
          months = (to.year - from.year) * 12 + to.month - from.month;
        if (months > 24) throw new P.ConflictError("retirement_period_requires_review");
        for (let index = 0; index <= Math.max(0, months); index++)
          (await tx.closingPeriods.find(t, w.id, A.shiftPayrollMonth(from, index)))?.ensureOpen();
      }
      employee.retire(date, now, reference);
      tx.employees.update(employee);
      recordChanges(tx, actor, employee);
      tx.revision.expect(t, revision);
      await tx.commit();
      return { employeeId: employeeId.value, retireDate: date.value, version: input.expectedVersion + 1 };
    },
  };
}
