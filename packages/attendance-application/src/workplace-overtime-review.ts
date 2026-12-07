import type { Finding } from "@kumibase/attendance-compliance";
import * as A from "@kumibase/attendance-domain";
import { eachDate } from "@kumibase/datetime";
import type { Actor } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import type { AttendanceDeps } from "./attendance.ts";
import type { MonthlyAttendance, ReportInput } from "./operations.ts";
import { workplaceEmploymentPeriods } from "./workplace-employment-periods.ts";
/** H30.12.28 Kihatsu1228015 Q7: 100h/80h aggregate across workplace transfers, 45h/360h/720h do not. */
export function createWorkplaceOvertimeReview(
  deps: Pick<AttendanceDeps, "uow" | "operationRules">,
  reports: (actor: Actor, input: ReportInput) => Promise<MonthlyAttendance>,
) {
  return async (
    actor: Actor,
    input: ReportInput,
    current: MonthlyAttendance,
    laborHistoryReference?: string,
  ): Promise<Finding[]> => {
    const tx = deps.uow.begin(),
      t = actor.membership.tenantId,
      id = P.EmployeeId.of(input.employeeId);
    const employment = await tx.employmentHistories.findByEmployee(t, id),
      employee = await tx.employees.findById(t, id);
    if (!employment || !employee) throw new P.ConflictError("employment_not_configured");
    const ids = [...new Set(employment.history.entries.map((entry) => entry.value.workplaceId.value))];
    if (ids.length === 1) return [];
    const month = A.PayrollMonth.of(input.month),
      target = await tx.workRules.findByWorkplace(t, P.WorkplaceId.of(input.workplaceId)),
      terms = target?.termsOn(P.CalendarDate.of(`${input.month}-01`));
    if (!terms) throw new P.ConflictError("work_rule_not_configured");
    const first = A.shiftPayrollMonth(month, -5).period(terms.closingDay).start;
    if (employee.hireDate.isAfter(first) && !laborHistoryReference)
      throw new P.ConflictError("labor_history_confirmation_required");
    if (laborHistoryReference) A.Reason.of(laborHistoryReference);
    const tenant = await tx.tenants.findById(t);
    if (!tenant) throw new P.NotFoundError("tenant_not_found");
    const law = deps.operationRules
      ?.overtime({ sme: tenant.size.isSme, specialMeasureWorkplace: false })
      .on(current.period.start);
    if (!law) throw new P.ConflictError("overtime_history_requires_review");
    if (!law.enforced) return [];
    const workplaces = [];
    for (const rawId of ids) {
      const workplaceId = P.WorkplaceId.of(rawId),
        rule = await tx.workRules.findByWorkplace(t, workplaceId);
      workplaces.push({ workplaceId, rule, periods: workplaceEmploymentPeriods(employee, employment, workplaceId) });
    }
    const combined: number[] = [];
    for (let index = 0; index < 6; index++) {
      const at = A.shiftPayrollMonth(month, index - 5),
        range = at.period(terms.closingDay);
      let sum = 0;
      for (const workplace of workplaces) {
        if (!workplace.periods.some((period) => period.start <= range.end.value && period.end >= range.start.value))
          continue;
        const rule = workplace.rule?.termsOn(range.start);
        if (!rule || !rule.closingDay.equals(terms.closingDay))
          throw new P.ConflictError("agreement_period_requires_split");
        const report =
          at.equals(month) && workplace.workplaceId.value === input.workplaceId
            ? current
            : await reports(actor, { ...input, month: at.value, workplaceId: workplace.workplaceId.value });
        if (
          report.period.start !== range.start.value ||
          report.period.end !== range.end.value ||
          report.warnings.some((warning) => warning.code !== "insufficient_break")
        )
          throw new P.ConflictError("overtime_history_requires_review");
        sum += report.totals.overtimeSeconds + report.totals.legalHolidaySeconds;
      }
      combined.push(sum);
    }
    // Validate coverage rather than silently accepting an empty generated period.
    if (eachDate(current.period.start, current.period.end).length < 28)
      throw new P.ConflictError("agreement_period_requires_split");
    return evaluateWorkplaceAbsoluteLimits(combined, current.period.start, {
      monthlyBelow: law.special.monthlyWithHolidayBelow,
      averageMax: law.special.multiMonthAverageMax,
      minMonths: law.special.averageWindowMonths.min,
      maxMonths: law.special.averageWindowMonths.max,
    });
  };
}

/** Distinct from workplace agreement limits. Compare exact sums rather than rounded averages. */
export function evaluateWorkplaceAbsoluteLimits(
  months: readonly number[],
  periodStart: string,
  limits: { monthlyBelow: number; averageMax: number; minMonths: number; maxMonths: number },
): Finding[] {
  P.CalendarDate.of(periodStart);
  if (
    months.length !== 6 ||
    months.some((value) => !Number.isSafeInteger(value) || value < 0) ||
    !Number.isSafeInteger(limits.monthlyBelow) ||
    limits.monthlyBelow <= 0 ||
    !Number.isSafeInteger(limits.averageMax) ||
    limits.averageMax <= 0 ||
    limits.minMonths !== 2 ||
    limits.maxMonths !== 6
  )
    throw new RangeError("invalid_workplace_overtime_figures");
  const findings: Finding[] = [],
    monthly = months.at(-1)!;
  if (monthly >= limits.monthlyBelow)
    findings.push({
      code: "law_monthly_100h",
      severity: "violation",
      periodStart,
      detail: { seconds: monthly, scope: "all_company_workplaces" },
    });
  for (let length = limits.minMonths; length <= limits.maxMonths; length++) {
    const sum = months.slice(-length).reduce((a, b) => a + b, 0);
    if (sum > length * limits.averageMax) {
      findings.push({
        code: "law_multi_month_average_80h",
        severity: "violation",
        periodStart,
        detail: { months: length, averageSeconds: Math.round(sum / length), scope: "all_company_workplaces" },
      });
      break;
    }
  }
  return findings;
}
