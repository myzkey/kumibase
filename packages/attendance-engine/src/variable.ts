import { eachDate, type LocalDate, type Period, periodDays, type Seconds, type Weekday } from "@kumibase/datetime";

import { applyPeriodFrame, classifyDaysAndWeeks, type DayClass, weekStartOf } from "./classify.ts";
import type { WorkingTimeRules } from "./rules.ts";
import type { DayContext, Warning } from "./types.ts";

/**
 * 1か月単位の変形労働時間制の判定(docs/domain/labor-law.md §5)。
 * 日 → 週 → 変形期間の3段で判定する。変形期間の外の日は所定の枠組みが違うため、週は期間の境で切る(LL-5.4 の制約)。
 */
export function classifyMonthlyVariable(p: {
  period: Period;
  weekStart: Weekday;
  countable: (date: LocalDate) => Seconds;
  scheduled: (date: LocalDate) => Seconds;
  rulesOn: (date: LocalDate) => WorkingTimeRules;
  dayContext: (date: LocalDate) => DayContext;
}): { classes: Map<LocalDate, DayClass>; warnings: Warning[] } {
  const dates = eachDate(p.period.start, p.period.end);
  const warnings: Warning[] = dates.flatMap((date) => {
    const context = p.dayContext(date);
    return !context.scheduledHoliday && !context.schedule ? [{ code: "variable_schedule_missing" as const, date }] : [];
  });
  // 端数週は製品の既存制約LL-5.4を保持。一次資料から未確認の処理を新たに推測しない。
  const group = (date: LocalDate) => {
    const start = weekStartOf(date, p.weekStart);
    return start < p.period.start ? p.period.start : start;
  };
  const scheduledByWeek = new Map<string, number>();
  for (const date of dates) {
    const key = group(date);
    scheduledByWeek.set(key, (scheduledByWeek.get(key) ?? 0) + p.scheduled(date));
  }
  const weekly = p.rulesOn(p.period.start).weeklyLimit;
  const classes = classifyDaysAndWeeks({
    dates,
    countable: p.countable,
    scheduled: p.scheduled,
    dailyThreshold: (date) => Math.max(p.rulesOn(date).dailyLimit, p.scheduled(date)),
    weekKey: group,
    weeklyThreshold: (key) => Math.max(weekly, scheduledByWeek.get(key) ?? 0),
  });
  applyPeriodFrame(classes, dates, Math.floor((weekly * periodDays(p.period)) / 7));
  return { classes, warnings };
}
