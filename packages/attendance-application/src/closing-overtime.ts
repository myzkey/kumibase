import {
  evaluateAgreement36,
  evaluateAgreementConditions,
  type Finding,
  type OvertimeLimitRuleProvider,
} from "@kumibase/attendance-compliance";
import * as A from "@kumibase/attendance-domain";
import { addDays, anniversaryAfterMonths, localDateOf, weekday, type Period } from "@kumibase/datetime";
import type { Actor } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import { agreementDayFigures } from "./agreement-day-figures.ts";
import type { AttendanceDeps } from "./attendance.ts";
import type { MonthlyAttendance, ReportInput } from "./operations.ts";
import type { AttendanceUnitOfWork } from "./ports.ts";
import {
  assessSpecialClauseActivation,
  type SpecialClauseActivation,
  type SpecialClauseAssessment,
} from "./special-clause-activation.ts";
import { workplaceEmploymentPeriods } from "./workplace-employment-periods.ts";
import { createWorkplaceOvertimeReview } from "./workplace-overtime-review.ts";

type Profile = { sme: boolean; specialMeasureWorkplace: boolean };
type ClosingOvertimeContext = {
  employee: P.Employee;
  workplace: P.Workplace;
  workRule: A.WorkRule | null;
  month: A.PayrollMonth;
  closingDay: A.ClosingDay;
  range: { start: P.CalendarDate; end: P.CalendarDate };
  report: MonthlyAttendance;
  profile: Profile;
  reviewed: string | null;
  activation: SpecialClauseActivation | undefined;
  input: { laborHistoryReference?: string | undefined; agreementDetailReference?: string | undefined };
};

/** Read and assess evidence only. The caller owns authorization, activation association, snapshots and commit. */
export function createClosingOvertimeReview(
  deps: Pick<AttendanceDeps, "clock" | "time" | "uow" | "operationRules">,
  reports: (actor: Actor, input: ReportInput) => Promise<MonthlyAttendance>,
  overtimeRules: (profile: Profile) => OvertimeLimitRuleProvider,
) {
  const now = () => P.Timestamp.of(deps.clock.now());
  return async (
    tx: Pick<AttendanceUnitOfWork, "overtimeAgreements" | "agreementConditions" | "employmentHistories">,
    actor: Actor,
    context: ClosingOvertimeContext,
  ) => {
    const { employee, workplace, workRule, month, closingDay, range, report, profile, reviewed, activation, input } =
      context;
    const t = actor.membership.tenantId;
    const knownIssues: string[] = [];
    const agreements = await tx.overtimeAgreements.listByWorkplace(t, workplace.id);
    const offset = deps.time.offsetAt(now().value, workplace.timeZone.value);
    const companyFindings = await createWorkplaceOvertimeReview(deps, reports)(
      actor,
      { employeeId: employee.id.value, workplaceId: workplace.id.value, month: month.value },
      report,
      input.laborHistoryReference,
    );
    knownIssues.push(...companyFindings.map((finding) => finding.code));
    if (companyFindings.length && !reviewed) throw new P.ConflictError("overtime_limit_review_required");
    const employment = await tx.employmentHistories.findByEmployee(t, employee.id);
    const workplacePeriods = employment ? workplaceEmploymentPeriods(employee, employment, workplace.id) : [];
    let specialClauseAssessment: SpecialClauseAssessment | null = null;
    const agreement = agreements.find((a) => a.filedOn && a.covers(range.start) && a.covers(range.end));
    if ((report.totals.overtimeSeconds || report.totals.legalHolidaySeconds) && !agreement)
      throw new P.ConflictError("overtime_agreement_required");
    const agreementDetailReference = input.agreementDetailReference
      ? A.Reason.of(input.agreementDetailReference).value
      : null;
    const conditionRecord = agreement ? await tx.agreementConditions.latest(t, agreement.id) : null;
    let conditionFindings: Finding[] = [];
    let dailyExceeded = false;
    let firstDailyExcessPeriod: Period | undefined;
    const excessPeriod = (day: MonthlyAttendance["days"][number]): Period => {
      if (!day.workIntervals.length) throw new P.ConflictError("agreement_daily_figures_requires_review");
      return {
        start: localDateOf(Math.min(...day.workIntervals.map((s) => s.start)), offset),
        end: localDateOf(Math.max(...day.workIntervals.map((s) => s.end)) - 1, offset),
      };
    };
    if (report.totals.overtimeSeconds || report.totals.legalHolidaySeconds) {
      if (!conditionRecord) throw new P.ConflictError("agreement_conditions_required");
      let days;
      try {
        days = agreementDayFigures({
          report,
          timeZoneOffset: offset,
          isLegalHoliday: (raw) => {
            const rule = workRule?.termsOn(P.CalendarDate.of(raw));
            if (!rule) throw new P.ConflictError("work_rule_not_effective");
            A.requireOperationalRule(rule);
            return rule.legalHoliday.day!.value === weekday(raw);
          },
        });
      } catch (error) {
        if (error instanceof RangeError) throw new P.ConflictError("agreement_daily_figures_requires_review");
        throw error;
      }
      const specialDay = conditionRecord.conditions.specialDailyOvertimeSeconds;
      const exceeded = report.days.find(
        (day) => day.overtimeSeconds > conditionRecord.conditions.generalDailyOvertimeSeconds,
      );
      dailyExceeded = specialDay !== null && exceeded !== undefined;
      if (dailyExceeded && exceeded) firstDailyExcessPeriod = excessPeriod(exceeded);
      conditionFindings = evaluateAgreementConditions({
        conditions: conditionRecord.conditions,
        employeeId: employee.id.value,
        periodStart: range.start.value,
        days,
        useSpecialDaily: activation !== undefined,
        dailyOvertimeApplicable: report.workSystem !== "flex",
        periodOvertimeSeconds: report.totals.overtimeSeconds,
      });
      knownIssues.push(...conditionFindings.map((f) => f.code));
      if (conditionFindings.length && !reviewed) throw new P.ConflictError("agreement_conditions_review_required");
    }
    if (agreement) {
      if (
        (report.workSystem === "flex" &&
          report.totals.overtimeSeconds > 0 &&
          agreement.filedOn!.value > range.start.value) ||
        report.days.some(
          (day) => day.date < agreement.filedOn!.value && (day.overtimeSeconds > 0 || day.legalHolidaySeconds > 0),
        )
      )
        throw new P.ConflictError("overtime_before_agreement_filed");
      const figures = [];
      const historyStart = P.CalendarDate.of(anniversaryAfterMonths(range.start.value, -5));
      if (employee.hireDate.isAfter(historyStart)) {
        if (!input.laborHistoryReference) throw new P.ConflictError("labor_history_confirmation_required");
        A.Reason.of(input.laborHistoryReference);
      }
      // Payroll and agreement months may differ: only equal boundaries are currently supported.
      if (agreement.periodStart.value.slice(8) !== range.start.value.slice(8))
        throw new P.ConflictError("agreement_period_requires_split");
      const first = addDays(anniversaryAfterMonths(agreement.periodStart.value, -5), 0);
      let yearOvertime = 0,
        firstMonthlyExcessPeriod: Period | undefined,
        firstAnnualExcessPeriod: Period | undefined;
      for (let start = first; start <= range.start.value; start = anniversaryAfterMonths(start, 1)) {
        const end = addDays(anniversaryAfterMonths(start, 1), -1);
        let overtimeSeconds = 0,
          legalHolidaySeconds = 0;
        if (
          end >= employee.hireDate.value &&
          (!employee.retireDate || start <= employee.retireDate.value) &&
          workplacePeriods.some((period) => period.start <= end && period.end >= start)
        ) {
          const m = A.PayrollMonth.containing(P.CalendarDate.of(end), closingDay);
          const r = m.equals(month)
            ? report
            : await reports(actor, { workplaceId: workplace.id.value, employeeId: employee.id.value, month: m.value });
          if (r.period.start !== start || r.period.end !== end)
            throw new P.ConflictError("agreement_period_requires_split");
          if (r.warnings.some((warning) => warning.code !== "insufficient_break"))
            throw new P.ConflictError("overtime_history_requires_review");
          overtimeSeconds = r.totals.overtimeSeconds;
          legalHolidaySeconds = r.totals.legalHolidaySeconds;
          if (start >= agreement.periodStart.value) {
            if (r.workSystem === "flex") {
              yearOvertime += overtimeSeconds;
              if (start === range.start.value && overtimeSeconds > agreement.limits.generalMonthly.seconds)
                firstMonthlyExcessPeriod = { start, end };
              if (!firstAnnualExcessPeriod && yearOvertime > agreement.limits.generalAnnual.seconds)
                firstAnnualExcessPeriod = { start, end };
            } else {
              let monthOvertime = 0;
              for (const day of r.days) {
                monthOvertime += day.overtimeSeconds;
                yearOvertime += day.overtimeSeconds;
                if (
                  start === range.start.value &&
                  firstMonthlyExcessPeriod === undefined &&
                  monthOvertime > agreement.limits.generalMonthly.seconds
                )
                  firstMonthlyExcessPeriod = excessPeriod(day);
                if (firstAnnualExcessPeriod === undefined && yearOvertime > agreement.limits.generalAnnual.seconds)
                  firstAnnualExcessPeriod = excessPeriod(day);
              }
            }
          }
        }
        const historicalAgreement = agreements.find(
          (a) => a.filedOn && a.covers(P.CalendarDate.of(start)) && a.covers(P.CalendarDate.of(end)),
        );
        const limitsApplicable = historicalAgreement
          ? overtimeRules(profile).on(historicalAgreement.periodStart.value).enforced
          : undefined;
        figures.push({
          periodStart: start,
          periodEnd: end,
          overtimeSeconds,
          legalHolidaySeconds,
          ...(limitsApplicable === undefined ? {} : { limitsApplicable }),
        });
      }
      const findings = evaluateAgreement36({
        agreement: agreement.toEngine(),
        months: figures,
        rules: overtimeRules(profile),
      });
      if (findings.some((f) => f.code === "history_incomplete"))
        throw new P.ConflictError("overtime_history_incomplete");
      const violations = findings.filter((f) => f.severity === "violation");
      knownIssues.push(...violations.map((v) => v.code));
      if (violations.length && !reviewed) throw new P.ConflictError("overtime_limit_review_required");
      specialClauseAssessment = assessSpecialClauseActivation({
        employeeId: employee.id.value,
        period: { start: range.start.value, end: range.end.value },
        agreement: agreement.toEngine(),
        figures,
        findings: [...findings, ...conditionFindings],
        now: now().value,
        timeZoneOffset: offset,
        ...(activation ? { activation } : {}),
        dailyExceeded,
        ...(firstDailyExcessPeriod ? { firstDailyExcessPeriod } : {}),
        ...(firstMonthlyExcessPeriod ? { firstMonthlyExcessPeriod } : {}),
        ...(firstAnnualExcessPeriod ? { firstAnnualExcessPeriod } : {}),
        ...(reviewed ? { violationRecordReason: reviewed } : {}),
      });
      if (specialClauseAssessment.status === "incomplete") throw new P.ConflictError("special_clause_review_required");
      if (specialClauseAssessment.status === "violation_recorded")
        knownIssues.push(...specialClauseAssessment.issues.map((issue) => `special_clause_${issue}`));
    }
    return { offset, agreementDetailReference, conditionRecord, specialClauseAssessment, issues: knownIssues };
  };
}
