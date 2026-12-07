import {
  evaluateAgreement36,
  evaluateAgreementConditions,
  type Finding,
  type MonthFigures,
} from "@kumibase/attendance-compliance";
import { PayrollMonth, Reason } from "@kumibase/attendance-domain";
import { addDays, anniversaryAfterMonths, diffDays, periodDays, startOfLocalDay, weekday } from "@kumibase/datetime";
import type { Actor } from "@kumibase/platform-application";
import {
  CalendarDate,
  ConflictError,
  EmployeeId,
  NotFoundError,
  ValidationError,
  WorkplaceId,
} from "@kumibase/platform-domain";

import { agreementDayFigures } from "./agreement-day-figures.ts";
import type { AttendanceDeps } from "./attendance.ts";
import type { MonthlyAttendance, ReportInput } from "./operations.ts";
import { workplaceEmploymentPeriods } from "./workplace-employment-periods.ts";
import { createWorkplaceOvertimeReview } from "./workplace-overtime-review.ts";

export type ComplianceInput = ReportInput & { laborHistoryReference?: string };
export type ComplianceResult = ReportInput & {
  agreementId: string | null;
  /** checkedは必要な入力で数値比較できた意味。違反がない保証ではなくfindingsも確認する */
  status: "checked" | "incomplete";
  findings: Finding[];
};

/**
 * 閲覧権限のある本人/担当者が、締め前にも36協定の実績・8割予兆・月途中予測を確認する。
 * 読取り専用。通知送信、監査主体の偽装、欠落月の0時間補完は行わない。
 */
export function createComplianceService(
  deps: AttendanceDeps,
  reports: (actor: Actor, input: ReportInput) => Promise<MonthlyAttendance>,
) {
  return {
    async evaluate(actor: Actor, input: ComplianceInput): Promise<ComplianceResult> {
      const employeeId = EmployeeId.of(input.employeeId),
        workplaceId = WorkplaceId.of(input.workplaceId),
        month = PayrollMonth.of(input.month);
      actor.membership.authorize("attendance.view", { employeeId });
      const t = actor.membership.tenantId,
        tx = deps.uow.begin();
      const revision = await tx.revision.read(t);
      const employee = await tx.employees.findById(t, employeeId),
        workplace = await tx.workplaces.findById(t, workplaceId);
      if (!employee || !employee.tenantId.equals(t)) throw new NotFoundError("employee_not_found");
      if (!workplace || !workplace.tenantId.equals(t)) throw new NotFoundError("workplace_not_found");
      const tenant = await tx.tenants.findById(t);
      if (!tenant) throw new NotFoundError("tenant_not_found");
      let agreementId: string | null = null;
      const response = (status: ComplianceResult["status"], findings: Finding[] = []): ComplianceResult => ({
        employeeId: employeeId.value,
        workplaceId: workplaceId.value,
        month: month.value,
        agreementId,
        status,
        findings,
      });
      if (!deps.operationRules) return response("incomplete");
      const rule = await tx.workRules.findByWorkplace(t, workplaceId),
        terms = rule?.termsOn(CalendarDate.of(`${month.value}-01`));
      if (!terms) return response("incomplete");
      const range = month.period(terms.closingDay),
        today = CalendarDate.of(deps.time.dateAt(deps.clock.now(), workplace.timeZone.value));
      if (
        today.isBefore(range.start) ||
        employee.hireDate.isAfter(range.end) ||
        (employee.retireDate && employee.retireDate.isBefore(range.start))
      )
        return response("incomplete");
      const employment = await tx.employmentHistories.findByEmployee(t, employeeId);
      const workplacePeriods = employment ? workplaceEmploymentPeriods(employee, employment, workplaceId) : [];
      if (!workplacePeriods.some((period) => period.start <= range.end.value && period.end >= range.start.value))
        return response("incomplete");
      const agreements = await tx.overtimeAgreements.listByWorkplace(t, workplaceId);
      const candidates = agreements.filter(
        (agreement) =>
          agreement.tenantId.equals(t) &&
          agreement.workplaceId.equals(workplaceId) &&
          agreement.filedOn &&
          !agreement.filedOn.isAfter(today) &&
          agreement.covers(range.start) &&
          agreement.covers(range.end),
      );
      if (candidates.length !== 1) return response("incomplete");
      const agreement = candidates[0]!;
      agreementId = agreement.id.value;
      // 給与月合計を起算日の異なる36月の数値へ流用しない。日別再分類の接続まで未判定。
      if (agreement.periodStart.value.slice(8) !== range.start.value.slice(8)) return response("incomplete");
      const provider = deps.operationRules.overtime({
        sme: tenant.size.isSme,
        specialMeasureWorkplace: workplace.specialMeasure,
      });
      const historyStart = anniversaryAfterMonths(range.start.value, -5);
      let incomplete = false;
      let confirmedNoOtherEmployment = false;
      if (employee.hireDate.value > historyStart) {
        if (input.laborHistoryReference) {
          Reason.of(input.laborHistoryReference);
          confirmedNoOtherEmployment = true;
        } else incomplete = true;
      }
      const figures: MonthFigures[] = [];
      let currentReport: MonthlyAttendance | null = null;
      const first = anniversaryAfterMonths(agreement.periodStart.value, -5);
      try {
        for (let start = first; start <= range.start.value; start = anniversaryAfterMonths(start, 1)) {
          const end = addDays(anniversaryAfterMonths(start, 1), -1);
          if (end < employee.hireDate.value && !confirmedNoOtherEmployment && employee.hireDate.value > historyStart) {
            // 前職の有無不明を既知の0hにしない。以後の既知実績からの違反/予兆は返せる。
            incomplete = true;
            continue;
          }
          let overtimeSeconds = 0,
            legalHolidaySeconds = 0;
          if (
            end >= employee.hireDate.value &&
            (!employee.retireDate || start <= employee.retireDate.value) &&
            workplacePeriods.some((period) => period.start <= end && period.end >= start)
          ) {
            const periodMonth = PayrollMonth.containing(CalendarDate.of(end), terms.closingDay);
            const report = await reports(actor, {
              employeeId: employeeId.value,
              workplaceId: workplaceId.value,
              month: periodMonth.value,
            });
            if (
              report.employeeId !== employeeId.value ||
              report.workplaceId !== workplaceId.value ||
              report.month !== periodMonth.value ||
              report.period.start !== start ||
              report.period.end !== end
            )
              return response("incomplete");
            if (periodMonth.equals(month)) currentReport = report;
            // 休憩不足自体は実労働の把握不能を意味しない。欠打刻/未対応制度等は未判定。
            if (report.warnings.some((warning) => warning.code !== "insufficient_break")) incomplete = true;
            if (report.days.some((day) => day.date > today.value && day.workedSeconds > 0))
              return response("incomplete");
            overtimeSeconds = report.totals.overtimeSeconds;
            legalHolidaySeconds = report.totals.legalHolidaySeconds;
            if (
              ((report.workSystem === "flex" &&
                report.totals.overtimeSeconds > 0 &&
                agreement.filedOn!.value > start) ||
                report.days.some(
                  (day) =>
                    day.date < agreement.filedOn!.value && (day.overtimeSeconds > 0 || day.legalHolidaySeconds > 0),
                )) &&
              start >= agreement.periodStart.value
            )
              incomplete = true;
          }
          const historical = agreements.filter(
            (candidate) =>
              candidate.tenantId.equals(t) &&
              candidate.workplaceId.equals(workplaceId) &&
              candidate.filedOn &&
              candidate.covers(CalendarDate.of(start)) &&
              candidate.covers(CalendarDate.of(end)),
          );
          if (historical.length > 1) incomplete = true;
          const limitsApplicable =
            historical.length === 1 ? provider.on(historical[0]!.periodStart.value).enforced : undefined;
          figures.push({
            periodStart: start,
            periodEnd: end,
            overtimeSeconds,
            legalHolidaySeconds,
            ...(limitsApplicable === undefined ? {} : { limitsApplicable }),
          });
        }
        const inProgress =
          !today.isBefore(range.start) && !today.isAfter(range.end)
            ? {
                elapsedDays: diffDays(range.start.value, today.value) + 1,
                totalDays: periodDays({ start: range.start.value, end: range.end.value }),
              }
            : undefined;
        const findings = evaluateAgreement36({
          agreement: agreement.toEngine(),
          months: figures,
          rules: provider,
          ...(inProgress ? { inProgress } : {}),
        });
        if (currentReport)
          findings.push(
            ...(await createWorkplaceOvertimeReview(deps, reports)(
              actor,
              input,
              currentReport,
              input.laborHistoryReference,
            )),
          );
        const recorded = await tx.agreementConditions.latest(t, agreement.id);
        if (!recorded) {
          incomplete = true;
          findings.push({
            code: "agreement_conditions_missing",
            severity: "warning",
            periodStart: range.start.value,
            detail: { agreementId: agreement.id.value },
          });
        } else {
          if (!recorded.tenantId.equals(t) || !recorded.agreementId.equals(agreement.id))
            throw new NotFoundError("agreement_conditions_not_found");
          if (!currentReport) throw new ConflictError("agreement_report_missing");
          if (
            currentReport.workSystem !== "flex" &&
            currentReport.days.reduce((sum, day) => sum + day.overtimeSeconds, 0) !==
              currentReport.totals.overtimeSeconds
          )
            throw new RangeError("agreement_overtime_total_mismatch");
          const offset = deps.time.offsetAt(
            startOfLocalDay(range.start.value, 0) + 12 * 3600,
            workplace.timeZone.value,
          );
          const days = agreementDayFigures({
            report: currentReport,
            timeZoneOffset: offset,
            isLegalHoliday: (date) => {
              const at = rule?.termsOn(CalendarDate.of(date));
              if (!at || at.legalHoliday.kind !== "weekday" || at.legalHoliday.day === null)
                throw new ConflictError("agreement_holiday_calendar_incomplete");
              if (deps.time.offsetAt(startOfLocalDay(date, offset) + 12 * 3600, workplace.timeZone.value) !== offset)
                throw new RangeError("agreement_timezone_transition_requires_review");
              return weekday(date) === at.legalHoliday.day.value;
            },
          });
          const daily = evaluateAgreementConditions({
            conditions: recorded.conditions,
            employeeId: employeeId.value,
            periodStart: range.start.value,
            days,
            useSpecialDaily: false,
            dailyOvertimeApplicable: currentReport.workSystem !== "flex",
            periodOvertimeSeconds: currentReport.totals.overtimeSeconds,
          });
          for (const finding of daily) {
            const special = recorded.conditions.specialDailyOvertimeSeconds;
            if (finding.code === "daily_over_agreement" && agreement.limits.special && special !== null) {
              incomplete = true;
              findings.push({
                code: "daily_special_clause_required",
                severity: "warning",
                periodStart: range.start.value,
                detail: { ...finding.detail, specialDailyLimit: special },
              });
              const seconds = finding.detail.overtimeSeconds;
              if (typeof seconds === "number" && seconds > special)
                findings.push({ ...finding, detail: { ...finding.detail, limit: special, limitKind: "special" } });
            } else findings.push(finding);
          }
        }
        // 複数のreportが異なる入力世代を読んだ結果を「checked」にしない。
        if ((await deps.uow.begin().revision.read(t)) !== revision) incomplete = true;
        if (findings.some((finding) => finding.code === "history_incomplete")) incomplete = true;
        return response(incomplete ? "incomplete" : "checked", findings);
      } catch (error) {
        if (error instanceof ConflictError || error instanceof ValidationError || error instanceof RangeError)
          return response("incomplete");
        // 認可失敗・存在を漏らせない対象・DB障害を未判定表示に隠さない。
        throw error;
      }
    },
  };
}
