import type { AbsenceRecord, FlexPeriodConditions } from "@kumibase/attendance-domain";
import { ConflictError } from "@kumibase/platform-domain";
export type FlexAbsenceDay = {
  date: string;
  standardDaySeconds: number;
  scheduledHoliday: boolean;
  legalHoliday: boolean;
  employed: boolean;
};
/** The reviewed company treatment is explicit; paid/unpaid status never determines contract reduction. */
export function flexAbsenceConditions(
  baseContractSeconds: number,
  profile: FlexPeriodConditions | null,
  days: readonly FlexAbsenceDay[],
  absences: readonly AbsenceRecord[],
) {
  let excluded = 0,
    scheduled = 0;
  const credits: { date: string; seconds: number }[] = [],
    absenceSeconds = new Map<string, number>();
  for (const day of days) {
    if (!day.employed || day.scheduledHoliday || day.legalHoliday) continue;
    scheduled += day.standardDaySeconds;
    let absent = 0,
      credit = 0;
    if (
      day.standardDaySeconds <= 0 &&
      absences.some((a) => a.isActive && a.start.value <= day.date && a.end.value >= day.date)
    )
      throw new ConflictError("flex_conditions_review_required");
    for (const absence of absences.filter((a) => a.isActive && a.start.value <= day.date && a.end.value >= day.date)) {
      const seconds = absence.unit === "day" ? day.standardDaySeconds : absence.secondsPerDay!;
      absent += seconds;
      const treatment = absence.policy.contractTreatment;
      if (treatment == null && !profile) throw new ConflictError("flex_conditions_review_required");
      if (treatment === "exclude") excluded += seconds;
      if (treatment === "credit") credit += seconds;
    }
    if (absent > day.standardDaySeconds) throw new ConflictError("overlapping_absence");
    absenceSeconds.set(day.date, absent);
    if (credit > 0) credits.push({ date: day.date, seconds: credit });
  }
  const contractSeconds =
    profile?.contractSeconds ??
    (scheduled > 0 && excluded >= scheduled ? 0 : Math.max(0, baseContractSeconds - excluded));
  return { contractSeconds, credits, absenceSeconds };
}
