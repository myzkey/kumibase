import { ValidationError, type Workplace } from "@kumibase/platform-domain";

import type { WorkRuleTerms } from "../work-rule/work-rule.ts";
import type { WorkSystemDefinition } from "./work-system.ts";

/** Pure calculation support and approved operational support are separate capabilities. */
export type AttendanceCapabilities = { readonly workSystems: readonly ("fixed" | "flex" | "monthly_variable")[] };
export const INITIAL_ATTENDANCE_CAPABILITIES: AttendanceCapabilities = Object.freeze({
  workSystems: Object.freeze(["fixed"] as const),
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
  if (definition.kind.value === "flex" && !definition.flex?.standardDaySeconds)
    throw new ValidationError("flex_standard_day_required");
}
