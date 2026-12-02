import type { Agreement36, Finding, MonthFigures } from "@kumibase/attendance-compliance";
import {
  addDays,
  anniversaryAfterMonths,
  anniversaryAfterYears,
  isValidLocalDate,
  localDateOf,
  type Period,
} from "@kumibase/datetime";
import { EmployeeId, Timestamp } from "@kumibase/platform-domain";

export type SpecialClauseActivation = {
  employeeId: string;
  periodStart: string;
  reference: string;
  temporaryReason: string;
  procedureAt: number;
  procedureContent: string;
  procedureParties: string;
  healthMeasureReference: string;
};

export type SpecialClauseAssessment = {
  required: boolean;
  monthlyExceeded: boolean;
  annualExceeded: boolean;
  dailyExceeded: boolean;
  monthlyOvertimeSeconds: number;
  annualOvertimeSeconds: number;
  status: "not_required" | "documented" | "incomplete" | "violation_recorded";
  issues: string[];
  activation: SpecialClauseActivation | null;
  violationRecordReason: string | null;
};

export type AssessSpecialClauseInput = {
  employeeId: string;
  /** 給与期間ではなく、当該36協定の1月に対応する期間 */
  period: Period;
  agreement: Agreement36;
  /** 協定年の初月から当月までの完全な実績。上限判定用の前5月を含めてもよい */
  figures: readonly MonthFigures[];
  /** 同じ入力でevaluateAgreement36した結果。違反を発動書類で消さない */
  findings: readonly Finding[];
  now: number;
  timeZoneOffset: number;
  activation?: SpecialClauseActivation;
  /** 原記録または確認した証拠から特定した初回超過時刻。不明なら推定しない */
  firstMonthlyExcessAt?: number;
  firstAnnualExcessAt?: number;
  /** 日別の特別値を使う会社協定の製品上の手続確認。45h超月数には加えない */
  dailyExceeded?: boolean;
  firstDailyExcessAt?: number;
  /** 超過瞬間が未特定の場合、実勤務が触れる暦日の範囲だけを保持する */
  firstDailyExcessPeriod?: Period;
  firstMonthlyExcessPeriod?: Period;
  firstAnnualExcessPeriod?: Period;
  /** 違反/立証不能を認めて記録する別経路。正常な発動へ変換する理由ではない */
  violationRecordReason?: string;
};

const text = (value: unknown, limit: number): string | null => {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= limit ? normalized : null;
};

/**
 * 特別条項の発動を数値上の特別上限と分離し、必要な証跡と時系列を検査する純関数。
 * documentedは資料が揃ったという意味。臨時事情の真実性、所定手続/措置の実効性、
 * 協定の締結/届出そのものは人が確認する。違反が合法化された意味ではない。
 */
export function assessSpecialClauseActivation(input: AssessSpecialClauseInput): SpecialClauseAssessment {
  EmployeeId.of(input.employeeId);
  Timestamp.of(input.now);
  if (
    !isValidLocalDate(input.period.start) ||
    !isValidLocalDate(input.period.end) ||
    input.period.end < input.period.start ||
    input.period.end !== addDays(anniversaryAfterMonths(input.period.start, 1), -1) ||
    !Number.isSafeInteger(input.timeZoneOffset) ||
    Math.abs(input.timeZoneOffset) > 86400
  ) {
    throw new RangeError("invalid special-clause assessment period or offset");
  }
  const yearEnd = anniversaryAfterYears(input.agreement.periodStart, 1);
  const rows = input.figures
    .filter(
      (figure) =>
        figure.periodStart >= input.agreement.periodStart &&
        figure.periodStart < yearEnd &&
        figure.periodEnd <= input.period.end,
    )
    .toSorted((a, b) => a.periodStart.localeCompare(b.periodStart));
  const current = rows.filter(
    (figure) => figure.periodStart === input.period.start && figure.periodEnd === input.period.end,
  );
  const issues: string[] = [];
  let expected = input.agreement.periodStart;
  for (const row of rows) {
    if (
      !isValidLocalDate(row.periodStart) ||
      !isValidLocalDate(row.periodEnd) ||
      row.periodEnd < row.periodStart ||
      row.periodStart !== expected ||
      !Number.isSafeInteger(row.overtimeSeconds) ||
      row.overtimeSeconds < 0 ||
      !Number.isSafeInteger(row.legalHolidaySeconds) ||
      row.legalHolidaySeconds < 0
    )
      issues.push("history_incomplete");
    expected = addDays(row.periodEnd, 1);
  }
  if (
    current.length !== 1 ||
    expected !== addDays(input.period.end, 1) ||
    input.findings.some((finding) => finding.code === "history_incomplete")
  )
    issues.push("history_incomplete");
  const monthly = current.length === 1 ? current[0]!.overtimeSeconds : 0;
  const annual = rows.reduce((sum, row) => sum + row.overtimeSeconds, 0);
  const monthlyExceeded = monthly > input.agreement.general.monthly,
    annualExceeded = annual > input.agreement.general.annual;
  const dailyExceeded = input.dailyExceeded ?? false;
  const required = monthlyExceeded || annualExceeded || dailyExceeded;
  const recordReason = input.violationRecordReason === undefined ? null : text(input.violationRecordReason, 2000);
  if (input.violationRecordReason !== undefined && recordReason === null)
    issues.push("violation_record_reason_invalid");
  const result = (
    status: SpecialClauseAssessment["status"],
    activation: SpecialClauseActivation | null = null,
  ): SpecialClauseAssessment => ({
    required,
    monthlyExceeded,
    annualExceeded,
    dailyExceeded,
    monthlyOvertimeSeconds: monthly,
    annualOvertimeSeconds: annual,
    status,
    issues: [...new Set(issues)],
    activation,
    violationRecordReason: recordReason,
  });
  if (issues.includes("history_incomplete")) return result("incomplete");
  const limitViolations = input.findings.filter((finding) => finding.severity === "violation");
  if (limitViolations.length > 0) issues.push("limit_violation");
  if (!required && limitViolations.length === 0) return result(issues.length === 0 ? "not_required" : "incomplete");
  if (required && !input.agreement.special) issues.push("special_clause_absent");
  let activation: SpecialClauseActivation | null = null;
  let invalidAssociation = false;
  if (required) {
    const submitted = input.activation;
    if (!submitted) issues.push("activation_missing");
    else {
      if (submitted.employeeId !== input.employeeId) {
        issues.push("employee_mismatch");
        invalidAssociation = true;
      }
      if (submitted.periodStart !== input.period.start) {
        issues.push("period_mismatch");
        invalidAssociation = true;
      }
      const reference = text(submitted.reference, 1000),
        temporaryReason = text(submitted.temporaryReason, 2000),
        procedureContent = text(submitted.procedureContent, 2000),
        procedureParties = text(submitted.procedureParties, 500),
        healthMeasureReference = text(submitted.healthMeasureReference, 1000);
      if (!reference) issues.push("reference_missing");
      if (!temporaryReason) issues.push("temporary_reason_missing");
      if (!procedureContent) issues.push("procedure_content_missing");
      if (!procedureParties) issues.push("procedure_parties_missing");
      if (!healthMeasureReference) issues.push("health_measure_reference_missing");
      const validProcedureTime =
        Number.isSafeInteger(submitted.procedureAt) && submitted.procedureAt >= 0 && submitted.procedureAt <= input.now;
      if (!validProcedureTime) {
        issues.push("invalid_procedure_time");
        invalidAssociation = true;
      }
      const checkExcess = (at: number | undefined, kind: "monthly" | "annual" | "daily", bounds?: Period) => {
        if (at === undefined) {
          if (!bounds) {
            issues.push("chronology_unconfirmed");
            return;
          }
          const start = kind === "annual" ? input.agreement.periodStart : input.period.start;
          if (
            !isValidLocalDate(bounds.start) ||
            !isValidLocalDate(bounds.end) ||
            bounds.start > bounds.end ||
            bounds.start < start ||
            bounds.end > input.period.end
          ) {
            issues.push("excess_time_outside_period");
            invalidAssociation = true;
            return;
          }
          if (!validProcedureTime) return;
          const date = localDateOf(submitted.procedureAt, input.timeZoneOffset);
          if (date > bounds.end) issues.push("procedure_after_excess");
          else if (date >= bounds.start) issues.push("chronology_unconfirmed");
          return;
        }
        if (!Number.isSafeInteger(at) || at < 0 || at > input.now) {
          issues.push("invalid_excess_time");
          invalidAssociation = true;
          return;
        }
        const date = localDateOf(at, input.timeZoneOffset);
        const start = kind === "annual" ? input.agreement.periodStart : input.period.start;
        if (date < start || date > input.period.end) {
          issues.push("excess_time_outside_period");
          invalidAssociation = true;
          return;
        }
        if (validProcedureTime && submitted.procedureAt > at) issues.push("procedure_after_excess");
      };
      if (monthlyExceeded) checkExcess(input.firstMonthlyExcessAt, "monthly", input.firstMonthlyExcessPeriod);
      if (annualExceeded) checkExcess(input.firstAnnualExcessAt, "annual", input.firstAnnualExcessPeriod);
      if (dailyExceeded) checkExcess(input.firstDailyExcessAt, "daily", input.firstDailyExcessPeriod);
      if (
        reference &&
        temporaryReason &&
        procedureContent &&
        procedureParties &&
        healthMeasureReference &&
        validProcedureTime &&
        !invalidAssociation
      ) {
        activation = {
          employeeId: submitted.employeeId,
          periodStart: submitted.periodStart,
          reference,
          temporaryReason,
          procedureAt: submitted.procedureAt,
          procedureContent,
          procedureParties,
          healthMeasureReference,
        };
      }
    }
  }
  if (invalidAssociation || issues.includes("violation_record_reason_invalid")) return result("incomplete");
  if (issues.length > 0) return result(recordReason ? "violation_recorded" : "incomplete", activation);
  return result("documented", activation);
}
