import { buildWorkSpans, type Punch, type Warning } from "@kumibase/attendance-engine";
import { addDays, startOfLocalDay, type Period } from "@kumibase/datetime";

/** 月をまたぐ継続勤務の法的な配賦が未確認のため、初期範囲で正常な確定にしない。 */
export function periodBoundaryWarnings(punches: readonly Punch[], period: Period, offset: number): Warning[] {
  const spans = buildWorkSpans(punches).spans;
  return [
    { at: startOfLocalDay(period.start, offset), date: period.start },
    { at: startOfLocalDay(addDays(period.end, 1), offset), date: period.end },
  ]
    .filter((boundary) => spans.some((span) => span.start < boundary.at && span.end > boundary.at))
    .map((boundary) => ({ code: "period_boundary_requires_review", date: boundary.date, at: boundary.at }));
}
