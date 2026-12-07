import type { ProtectedMonthFacts } from "@kumibase/attendance-domain";
import type { CalculationResult, DayContext } from "@kumibase/attendance-engine";
import { eachDate, overlapWithAll, startOfLocalDay } from "@kumibase/datetime";
/** Restrictions on holidays/night work use civil dates, including the next day's part of a night shift. */
export function protectedMonthFacts(
  report: CalculationResult,
  dayContext: (date: string) => DayContext,
  offset: number,
): ProtectedMonthFacts {
  const intervals = report.days.flatMap((d) => d.workIntervals);
  const days = eachDate(report.period.start, report.period.end).map((date) => {
    const start = startOfLocalDay(date, offset),
      source = report.days.find((d) => d.date === date);
    const workedSeconds = overlapWithAll(intervals, { start, end: start + 86400 });
    return {
      date,
      workedSeconds,
      prescribedExcessSeconds: source
        ? source.extraWithinStatutorySeconds + source.overtimeSeconds + source.legalHolidaySeconds
        : 0,
      statutoryOvertimeSeconds: source?.overtimeSeconds ?? 0,
      holidaySeconds: dayContext(date).legalHoliday ? workedSeconds : 0,
      nightSeconds:
        overlapWithAll(intervals, { start, end: start + 5 * 3600 }) +
        overlapWithAll(intervals, { start: start + 22 * 3600, end: start + 86400 }),
    };
  });
  return {
    start: report.period.start,
    end: report.period.end,
    statutoryOvertimeSeconds: report.totals.overtimeSeconds,
    prescribedExcessSeconds: report.flex
      ? report.flex.withinStatutoryExcessSeconds + report.totals.overtimeSeconds
      : report.totals.extraWithinStatutorySeconds + report.totals.overtimeSeconds,
    flex: report.workSystem === "flex",
    days,
  };
}
