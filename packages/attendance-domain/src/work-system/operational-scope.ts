import { ValidationError, type Workplace } from "@kumibase/platform-domain";

import type { WorkRuleTerms } from "../work-rule/work-rule.ts";
import type { WorkSystemDefinition } from "./work-system.ts";

/** Pure calculation support and approved operational support are separate capabilities. */
export type AttendanceCapabilities = {
  readonly workSystems: readonly ("fixed" | "flex" | "monthly_variable")[];
  readonly flexPolicy?: "one_month" | "up_to_three_months";
  readonly closingWorkSystems?: readonly ("fixed" | "flex" | "monthly_variable")[];
};
export const INITIAL_ATTENDANCE_CAPABILITIES: AttendanceCapabilities = Object.freeze({
  workSystems: Object.freeze(["fixed", "flex"] as const),
  closingWorkSystems: Object.freeze(["fixed", "flex"] as const),
  flexPolicy: "up_to_three_months",
});
export function requireOperationalRule(rule: WorkRuleTerms): void {
  if (rule.autoDeductBreak) throw new ValidationError("automatic_break_deduction_not_supported");
  if (rule.legalHoliday.kind !== "weekday") throw new ValidationError("calendar_legal_holiday_not_supported");
}
export function requireOperationalWorkplace(workplace: Workplace): void {
  if (workplace.specialMeasure) throw new ValidationError("special_measure_eligibility_required");
  if (workplace.timeZone.value !== "Asia/Tokyo") throw new ValidationError("attendance_timezone_not_supported");
}
export function requireOperationalSystem(
  definition: WorkSystemDefinition,
  capabilities = INITIAL_ATTENDANCE_CAPABILITIES,
): void {
  if (!capabilities.workSystems.includes(definition.kind.value))
    throw new ValidationError("work_system_operational_support_pending");
  if (definition.kind.value === "flex" && capabilities.flexPolicy !== undefined) {
    const f = definition.flex!;
    if (
      (capabilities.flexPolicy === "one_month" && f.settlementMonths.value !== 1) ||
      f.frameBasis.value !== "statutory"
    )
      throw new ValidationError("flex_one_month_required");
    if (!f.contractSeconds || f.contractSeconds.seconds > 160 * 3600 * f.settlementMonths.value)
      throw new ValidationError("flex_contract_profile_required");
    if (f.standardDaySeconds && f.standardDaySeconds.seconds % 60 !== 0)
      throw new ValidationError("flex_standard_day_whole_minutes");
    if (!f.operationReview) throw new ValidationError("flex_operation_review_required");
    if (
      f.settlementMonths.value > 1 &&
      (!f.operationReview.settlementAnchorDate || !f.operationReview.agreementFiledOn)
    )
      throw new ValidationError("flex_multimonth_review_required");
  }
  if (definition.kind.value === "flex" && !definition.flex?.standardDaySeconds)
    throw new ValidationError("flex_standard_day_required");
}

export function requireFlexForecastPeriod(
  definition: WorkSystemDefinition,
  input: { start: string; end: string; hireDate: string; retireDate: string | null; contractReviewed?: boolean },
): void {
  if (definition.kind.value !== "flex") return;
  if (
    (input.hireDate > input.start || (input.retireDate !== null && input.retireDate < input.end)) &&
    !input.contractReviewed &&
    definition.flex?.operationReview?.partialPeriodMethod !== "calendar_days"
  )
    throw new ValidationError("flex_partial_period_requires_review");
}
