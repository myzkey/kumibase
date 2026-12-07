import * as A from "@kumibase/attendance-domain";
import type { Actor } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import type { AttendanceDeps } from "./attendance.ts";
import { workplaceEmploymentPeriods } from "./workplace-employment-periods.ts";
/** Validate both workplace rules before a future transfer is written by the platform service. */
export function createWorkplaceTransferValidation(deps: Pick<AttendanceDeps, "uow">) {
  return async (
    actor: Actor,
    input: { employeeId: string; fromWorkplaceId: string; toWorkplaceId: string; effectiveFrom: string },
  ) => {
    const tx = deps.uow.begin(),
      t = actor.membership.tenantId,
      id = P.EmployeeId.of(input.employeeId),
      date = P.CalendarDate.of(input.effectiveFrom);
    const employee = await tx.employees.findById(t, id),
      employment = await tx.employmentHistories.findByEmployee(t, id),
      assignment = await tx.attendanceAssignments.findByEmployee(t, id);
    if (!employee || !employment || !assignment) throw new P.ConflictError("attendance_not_configured");
    const terms = assignment.termsOn(date);
    const system = terms ? await tx.workSystems.findById(t, terms.workSystemId) : null,
      definition = system?.definitionOn(date);
    if (!definition || definition.kind.value !== "flex")
      throw new P.ValidationError("workplace_transfer_requires_flex_review");
    A.requireOperationalSystem(definition);
    if (definition.flex?.operationReview?.partialPeriodMethod !== "calendar_days")
      throw new P.ValidationError("flex_partial_period_requires_review");
    const rules = [];
    for (const raw of [input.fromWorkplaceId, input.toWorkplaceId]) {
      const w = await tx.workplaces.findById(t, P.WorkplaceId.of(raw));
      if (!w) throw new P.NotFoundError("workplace_not_found");
      A.requireOperationalWorkplace(w);
      const rule = await tx.workRules.findByWorkplace(t, w.id),
        at = rule?.termsOn(date),
        calendar = await tx.holidayCalendars.findByWorkplace(t, w.id);
      if (!at || !calendar?.patternOn(date)) throw new P.ConflictError("calendar_not_configured");
      A.requireOperationalRule(at);
      const month = A.PayrollMonth.containing(date, at.closingDay),
        range = month.period(at.closingDay);
      if (!rule?.termsOn(range.start) || !calendar.patternOn(range.start))
        throw new P.ConflictError("calendar_not_configured");
      if ((await tx.closingPeriods.find(t, w.id, month))?.isClosed) throw new P.ConflictError("period_closed");
      if (definition.flex.settlementMonths.value > 1) {
        const fallback = A.PayrollMonth.containing(assignment.history.entries[0]!.effectiveFrom, at.closingDay).period(
          at.closingDay,
        ).start;
        const window = A.flexSettlementWindow(
          definition.flex,
          month,
          at.closingDay,
          fallback,
          employee.hireDate,
          employee.retireDate,
        );
        for (let prior = 0; prior < window.index; prior++)
          (await tx.closingPeriods.find(t, w.id, A.shiftPayrollMonth(window.startMonth, prior)))?.ensureOpen();
      }
      if (
        raw === input.toWorkplaceId &&
        workplaceEmploymentPeriods(employee, employment, w.id).some(
          (p) => p.start <= range.end.value && p.end >= range.start.value,
        )
      )
        throw new P.ValidationError("workplace_multiple_segments_require_review");
      rules.push(at);
    }
    if (!rules[0]!.closingDay.equals(rules[1]!.closingDay) || !rules[0]!.weekStart.equals(rules[1]!.weekStart))
      throw new P.ValidationError("workplace_transfer_requires_matching_periods");
  };
}
