import {
  DAY,
  type Interval,
  type LocalDate,
  localDateOf,
  overlap,
  type Seconds,
  startOfLocalDay,
  subtractIntervals,
  totalLength,
} from "@kumibase/datetime";

import { requiredBreak, type WorkingTimeRules } from "./rules.ts";
import type { AttributedPiece } from "./spans.ts";
import type { DayContext, Warning } from "./types.ts";

export type DayMeasure = {
  date: LocalDate;
  workIntervals: Interval[];
  workedSeconds: Seconds;
  legalHolidaySeconds: Seconds;
  lateNightSeconds: Seconds;
  recordedBreakSeconds: Seconds;
  deductedBreakSeconds: Seconds;
  countableSeconds: Seconds;
};
export type MeasureContext = {
  tzOffset: Seconds;
  dayContext: (date: LocalDate) => DayContext;
  rulesOn: (date: LocalDate) => WorkingTimeRules;
  autoDeductBreakShortfall: boolean;
  waivedDates: ReadonlySet<LocalDate>;
};

/** 勤務日の実働を確定してから、各実働区間を暦日の境界で測る。休憩義務で記録を書き換えない。 */
export function measureDays(
  pieces: readonly AttributedPiece[],
  ctx: MeasureContext,
): { days: Map<LocalDate, DayMeasure>; warnings: Warning[] } {
  const days = new Map<LocalDate, DayMeasure>();
  const warnings: Warning[] = [];
  const dates = new Set(pieces.map((piece) => piece.workDate));
  for (const date of dates) {
    const shifts = pieces.filter((piece) => piece.workDate === date).toSorted((a, b) => a.start - b.start);
    const workIntervals = shifts.flatMap((shift) => subtractIntervals([shift], shift.breaks));
    const workedSeconds = totalLength(workIntervals);
    // 確定した勤務内の記録休憩と、同一勤務日の中抜けだけを数える。
    const recordedBreakSeconds = shifts.reduce(
      (total, shift, index) =>
        total + totalLength(shift.breaks) + (index === 0 ? 0 : Math.max(0, shift.start - shifts[index - 1]!.end)),
      0,
    );
    const rule = ctx.rulesOn(date);
    const requiredSeconds = requiredBreak(rule, workedSeconds);
    if (recordedBreakSeconds < requiredSeconds)
      warnings.push({
        code: "insufficient_break",
        date,
        detail: { requiredSeconds, recordedSeconds: recordedBreakSeconds },
      });
    let legalHolidaySeconds = 0;
    let lateNightSeconds = 0;
    for (const work of workIntervals) {
      let cursor = work.start;
      while (cursor < work.end) {
        const calendarDate = localDateOf(cursor, ctx.tzOffset);
        const midnight = startOfLocalDay(calendarDate, ctx.tzOffset);
        const end = Math.min(work.end, midnight + DAY);
        const slice = { start: cursor - midnight, end: end - midnight };
        if (ctx.dayContext(calendarDate).legalHoliday) legalHolidaySeconds += end - cursor;
        const night = rule.lateNight;
        lateNightSeconds +=
          night.start > night.end
            ? overlap(slice, { start: 0, end: night.end }) + overlap(slice, { start: night.start, end: DAY })
            : overlap(slice, night);
        cursor = end;
      }
    }
    days.set(date, {
      date,
      workIntervals,
      workedSeconds,
      legalHolidaySeconds,
      lateNightSeconds,
      recordedBreakSeconds,
      deductedBreakSeconds: 0,
      countableSeconds: workedSeconds - legalHolidaySeconds,
    });
  }
  return { days, warnings };
}
