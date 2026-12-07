import { DAY, parseLocalDate } from "@kumibase/datetime";

import type { WorkingTimeRules } from "./rules.ts";
import type { CalculationInput, DayContext } from "./types.ts";

function integer(value: number, minimum = 0): void {
  if (!Number.isSafeInteger(value) || value < minimum)
    throw new RangeError("calculation requires finite integer quantities");
}
export function validateCalculationInput(input: CalculationInput): void {
  parseLocalDate(input.period.start);
  parseLocalDate(input.period.end);
  if (input.period.start > input.period.end) throw new RangeError("calculation period is reversed");
  if (!Number.isSafeInteger(input.timeZoneOffset)) throw new RangeError("time zone offset must be integer seconds");
  integer(input.weekStart);
  if (input.weekStart > 6) throw new RangeError("invalid week start");
  for (const leave of [...(input.paidLeave ?? []), ...(input.contractCredits ?? [])]) {
    parseLocalDate(leave.date);
    integer(leave.seconds);
  }
  if (input.workSystem.kind === "flex") {
    const s = input.workSystem.settlement;
    for (const count of [input.workSystem.activeCalendarDays, input.workSystem.averageCalendarDays]) {
      if (count !== undefined) {
        integer(count, 1);
        if (count > 93) throw new RangeError("invalid flex calendar days");
      }
    }
    integer(s.months, 1);
    integer(s.index);
    for (const prior of s.prior) {
      for (const value of [
        prior.actualSeconds,
        prior.leaveSeconds,
        prior.legalFrameSeconds,
        prior.contractSeconds,
        prior.overtimeSeconds,
      ])
        integer(value);
      if (prior.overtimeSeconds > prior.actualSeconds) throw new RangeError("flex overtime exceeds actual hours");
    }
    for (const value of [
      input.workSystem.contractSeconds,
      input.workSystem.settlementContractSeconds,
      input.workSystem.carriedShortageSeconds,
    ])
      if (value !== undefined) integer(value);
  }
}
export function validateDayContext(context: DayContext): void {
  if (typeof context.legalHoliday !== "boolean" || typeof context.scheduledHoliday !== "boolean")
    throw new RangeError("invalid holiday context");
  const s = context.schedule;
  if (!s) return;
  integer(s.start);
  integer(s.end, 1);
  integer(s.breakSeconds);
  if (s.start >= DAY || s.end <= s.start || s.end > s.start + DAY || s.breakSeconds > s.end - s.start)
    throw new RangeError("invalid daily schedule");
}
export function validateWorkingTimeRules(rules: WorkingTimeRules): void {
  if (rules.premiumTransitionRequiresReviewFrom !== undefined)
    parseLocalDate(rules.premiumTransitionRequiresReviewFrom);
  for (const value of [
    rules.dailyLimit,
    rules.weeklyLimit,
    rules.flexMultiMonthWeeklyLimit,
    rules.flex.maxSettlementMonths,
    rules.flex.multiMonthWeeklyAverageLimit,
  ])
    integer(value, 1);
  for (const value of [rules.lateNight.start, rules.lateNight.end]) {
    integer(value);
    if (value > DAY) throw new RangeError("invalid night window");
  }
  if (rules.overtimePremiumThreshold !== null) integer(rules.overtimePremiumThreshold);
  for (const row of rules.breaks) {
    integer(row.over);
    integer(row.required);
  }
}
