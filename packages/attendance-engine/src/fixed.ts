import { eachDate, type LocalDate, type Period, type Seconds, type Weekday } from "@kumibase/datetime";

import { classifyDaysAndWeeks, type DayClass, weekStartOf } from "./classify.ts";
import type { WorkingTimeRules } from "./rules.ts";

/**
 * 固定時間制の判定(docs/domain/labor-law.md §4)。
 * 1日8時間 → 週40時間の二段で判定する。月をまたぐ週も週全体で判定するため、期首の週起算日から累計する。
 */
export function classifyFixed(p: {
  period: Period;
  weekStart: Weekday;
  countable: (date: LocalDate) => Seconds;
  scheduled: (date: LocalDate) => Seconds;
  rulesOn: (date: LocalDate) => WorkingTimeRules;
}): Map<LocalDate, DayClass> {
  return classifyDaysAndWeeks({
    dates: eachDate(weekStartOf(p.period.start, p.weekStart), p.period.end),
    countable: p.countable,
    scheduled: p.scheduled,
    dailyThreshold: (d) => p.rulesOn(d).dailyLimit,
    weekKey: (d) => weekStartOf(d, p.weekStart),
    weeklyThreshold: (key) => p.rulesOn(key).weeklyLimit,
  });
}
