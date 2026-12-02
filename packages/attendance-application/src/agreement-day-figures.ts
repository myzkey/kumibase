import type { AgreementDayFigures } from "@kumibase/attendance-compliance";
import type { DayResult } from "@kumibase/attendance-engine";
import {
  DAY,
  eachDate,
  localDateOf,
  parseLocalDate,
  startOfLocalDay,
  type Interval,
  type Period,
} from "@kumibase/datetime";

export type AgreementDayFiguresInput = {
  report: {
    period: Period;
    days: readonly DayResult[];
    totals: { legalHolidaySeconds: number };
  };
  timeZoneOffset: number;
  isLegalHoliday: (date: string) => boolean;
};
const quantity = (value: number) => {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError("invalid_agreement_day_quantity");
};
const length = (intervals: readonly Interval[]) => intervals.reduce((sum, span) => sum + span.end - span.start, 0);
function union(intervals: readonly Interval[]): Interval[] {
  const sorted = intervals.map((span) => ({ ...span })).toSorted((a, b) => a.start - b.start || a.end - b.end);
  const result: Interval[] = [];
  for (const span of sorted) {
    if (!Number.isSafeInteger(span.start) || !Number.isSafeInteger(span.end) || span.end < span.start)
      throw new RangeError("invalid_agreement_work_interval");
    if (span.end === span.start) continue;
    const previous = result.at(-1);
    if (previous && span.start <= previous.end) previous.end = Math.max(previous.end, span.end);
    else result.push(span);
  }
  return result;
}

/**
 * Keep overtime on its reported work date, but classify holiday work on actual calendar dates.
 * Complete reports only: an interval leaving the supplied period cannot be clipped into a passing result.
 * Original punches, report dates and intervals are never modified.
 */
export function agreementDayFigures(input: AgreementDayFiguresInput): AgreementDayFigures[] {
  const { report, timeZoneOffset } = input;
  parseLocalDate(report.period.start);
  parseLocalDate(report.period.end);
  if (
    report.period.start > report.period.end ||
    !Number.isSafeInteger(timeZoneOffset) ||
    Math.abs(timeZoneOffset) > DAY
  )
    throw new RangeError("invalid_agreement_report_period_or_offset");
  quantity(report.totals.legalHolidaySeconds);
  const dates = eachDate(report.period.start, report.period.end);
  const rows = new Map<string, { date: string; overtimeSeconds: number; holidayIntervals: Interval[] }>();
  const holidays = new Map<string, boolean>();
  for (const date of dates) {
    const holiday = input.isLegalHoliday(date);
    if (typeof holiday !== "boolean") throw new RangeError("agreement_holiday_calendar_incomplete");
    holidays.set(date, holiday);
    rows.set(date, { date, overtimeSeconds: 0, holidayIntervals: [] });
  }
  if (report.days.length !== dates.length) throw new RangeError("agreement_report_days_incomplete");
  const periodStart = startOfLocalDay(report.period.start, timeZoneOffset);
  const periodEnd = startOfLocalDay(report.period.end, timeZoneOffset) + DAY;
  const seen = new Set<string>();
  const ownership: { start: number; end: number; date: string }[] = [];
  for (const day of report.days) {
    parseLocalDate(day.date);
    const row = rows.get(day.date);
    if (!row) throw new RangeError("agreement_report_day_outside_period");
    if (seen.has(day.date)) throw new RangeError("agreement_report_day_duplicate");
    seen.add(day.date);
    quantity(day.overtimeSeconds);
    quantity(day.workedSeconds);
    quantity(day.legalHolidaySeconds);
    const actual = union(day.workIntervals);
    if (length(actual) !== day.workedSeconds) throw new RangeError("agreement_day_worked_quantity_mismatch");
    row.overtimeSeconds = day.overtimeSeconds;
    let holidaySeconds = 0;
    for (const span of actual) {
      if (span.start < periodStart || span.end > periodEnd) throw new RangeError("agreement_interval_outside_period");
      if (span.start < startOfLocalDay(day.date, timeZoneOffset))
        throw new RangeError("agreement_interval_attribution_mismatch");
      ownership.push({ ...span, date: day.date });
      let cursor = span.start;
      while (cursor < span.end) {
        const date = localDateOf(cursor, timeZoneOffset),
          midnight = startOfLocalDay(date, timeZoneOffset);
        const end = Math.min(span.end, midnight + DAY);
        if (holidays.get(date)) {
          rows.get(date)!.holidayIntervals.push({ start: cursor - midnight, end: end - midnight });
          holidaySeconds += end - cursor;
        }
        cursor = end;
      }
    }
    if (holidaySeconds !== day.legalHolidaySeconds || day.overtimeSeconds > day.workedSeconds - holidaySeconds)
      throw new RangeError("agreement_day_holiday_or_overtime_quantity_mismatch");
  }
  const ordered = ownership.toSorted((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < ordered.length; i++) {
    if (ordered[i]!.start < ordered[i - 1]!.end) throw new RangeError("agreement_intervals_overlap_between_workdays");
  }
  const result = dates.map((date): AgreementDayFigures => {
    const row = rows.get(date)!;
    return { date: row.date, overtimeSeconds: row.overtimeSeconds, holidayIntervals: union(row.holidayIntervals) };
  });
  if (result.reduce((sum, row) => sum + length(row.holidayIntervals), 0) !== report.totals.legalHolidaySeconds)
    throw new RangeError("agreement_holiday_total_mismatch");
  return result;
}
