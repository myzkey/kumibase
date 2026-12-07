import type { HourlyLeaveAgreement, WorkSystemDefinition } from "@kumibase/attendance-domain";
import { ValidationError } from "@kumibase/platform-domain";

/** MHLW p7: use prescribed daily hours, rounding each day's fraction up to an hour.
 * Different daily schedules need a confirmed period average; this product does not infer one.
 * https://www.mhlw.go.jp/content/11200000/091214-1_04.pdf
 */
export function requireHourlyLeaveConversion(
  definition: WorkSystemDefinition,
  agreement: HourlyLeaveAgreement | null,
  effectiveStandardSeconds?: number,
): void {
  if (!agreement) return;
  if (definition.kind.value === "flex") {
    if (definition.flex?.frameBasis.value !== "statutory")
      throw new ValidationError("hourly_leave_average_requires_review");
    const seconds = effectiveStandardSeconds ?? definition.flex?.standardDaySeconds?.seconds;
    if (!seconds) throw new ValidationError("hourly_leave_average_requires_review");
    if (effectiveStandardSeconds === undefined && agreement.hoursPerDay !== Math.ceil(seconds / 3600))
      throw new ValidationError("hourly_leave_hours_mismatch");
    if (agreement.unitHours !== null && agreement.unitHours * 3600 > seconds)
      throw new ValidationError("hourly_leave_unit_exceeds_schedule");
    return;
  }
  if (definition.kind.value !== "fixed") throw new ValidationError("hourly_leave_average_requires_review");
  const seconds = definition.fixedWeekdays
    ? definition.fixedWeekdays.flatMap((day) => (day.schedule ? [day.schedule.workSeconds] : []))
    : definition.schedule
      ? [definition.schedule.workSeconds]
      : [];
  if (!seconds.length || new Set(seconds).size !== 1) throw new ValidationError("hourly_leave_average_requires_review");
  if (agreement.hoursPerDay !== Math.ceil(seconds[0]! / 3600)) throw new ValidationError("hourly_leave_hours_mismatch");
  if (agreement.unitHours !== null && agreement.unitHours * 3600 > seconds[0]!)
    throw new ValidationError("hourly_leave_unit_exceeds_schedule");
}
