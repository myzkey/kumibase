import {
  atLocalTime,
  eachDate,
  type LocalDate,
  localDateOf,
  overlapWithAll,
  periodDays,
  type Seconds,
} from "@kumibase/datetime";

import { type DayClass, scheduledSeconds, weekStartOf } from "./classify.ts";
import { type DayMeasure, measureDays } from "./daily.ts";
import { classifyFixed } from "./fixed.ts";
import { calculateFlexMonth } from "./flex.ts";
import type { WorkingTimeRules } from "./rules.ts";
import { attributeSpans, buildWorkSpans } from "./spans.ts";
import type {
  CalculationInput,
  CalculationResult,
  DayContext,
  DayResult,
  FlexResult,
  PeriodTotals,
  Warning,
} from "./types.ts";
import { validateCalculationInput, validateDayContext, validateWorkingTimeRules } from "./validation.ts";
import { classifyMonthlyVariable } from "./variable.ts";

export * from "./types.ts";
export {
  forecastFlexMonth,
  type FlexForecastDay,
  type FlexForecastInput,
  type FlexForecastPlan,
  type FlexForecastResult,
} from "./flex-forecast.ts";
export * from "./rules.ts";
export { buildWorkSpans, attributeSpans, type WorkSpan, type AttributedPiece } from "./spans.ts";
export { scheduledSeconds, weekStartOf } from "./classify.ts";

/**
 * 1人・1期間の労働時間を集計する。
 *
 * 純関数: DB・現在時刻・環境に依存しない。同じ入力からは常に同じ結果を返す。
 * 金額は計算しない。出力は時間区分ごとの秒数まで。
 */
export function calculate(input: CalculationInput): CalculationResult {
  validateCalculationInput(input);
  const { period, workSystem, dayContext: readDayContext, weekStart } = input;
  const tzOffset = input.timeZoneOffset;
  const contextCache = new Map<LocalDate, DayContext>();
  const dayContext = (date: LocalDate): DayContext => {
    let context = contextCache.get(date);
    if (!context) {
      context = readDayContext(date);
      validateDayContext(context);
      contextCache.set(date, context);
    }
    return context;
  };

  const warnings: Warning[] = [];
  const rulesCache = new Map<LocalDate, WorkingTimeRules>();
  const rulesOn = (date: LocalDate): WorkingTimeRules => {
    let r = rulesCache.get(date);
    if (!r) {
      r = input.rules.on(date);
      validateWorkingTimeRules(r);
      const transition = r.premiumTransitionRequiresReviewFrom;
      if (
        transition !== undefined &&
        period.start < transition &&
        transition <= period.end &&
        !warnings.some(
          (warning) => warning.code === "overtime_premium_transition_requires_review" && warning.date === transition,
        )
      ) {
        warnings.push({ code: "overtime_premium_transition_requires_review", date: transition });
      }
      rulesCache.set(date, r);
    }
    return r;
  };

  const { spans, warnings: spanWarnings } = buildWorkSpans(input.punches);
  const { pieces, warnings: attributionWarnings } = attributeSpans(spans, dayContext, tzOffset);
  const { days: measures, warnings: measureWarnings } = measureDays(pieces, {
    tzOffset,
    dayContext,
    rulesOn,
    autoDeductBreakShortfall: input.options?.autoDeductBreakShortfall ?? false,
    waivedDates: new Set(input.breakDeductionWaivers ?? []),
  });

  const inPeriod = (d: LocalDate) => d >= period.start && d <= period.end;
  const warningStart = workSystem.kind === "fixed" ? weekStartOf(period.start, weekStart) : period.start;
  for (const w of [...spanWarnings, ...attributionWarnings, ...measureWarnings]) {
    const affectedSpan =
      w.at !== undefined && ["duplicate_break_start", "break_end_without_start", "break_not_ended"].includes(w.code)
        ? spans.find((span) => span.start <= w.at! && w.at! <= span.end)
        : undefined;
    // A break error discovered at tomorrow's clock-out belongs to the original work date.
    // Prior-month errors in this week's input must not disappear from the weekly calculation.
    const date = w.date ?? (w.at !== undefined ? localDateOf(affectedSpan?.start ?? w.at, tzOffset) : undefined);
    if (date !== undefined && date >= warningStart && date <= period.end) warnings.push({ ...w, date });
  }

  const periodDates = eachDate(period.start, period.end);
  const countable = (d: LocalDate) => measures.get(d)?.countableSeconds ?? 0;
  const scheduled = (d: LocalDate) => scheduledSeconds(dayContext(d).schedule);

  const leaveByDate = new Map<LocalDate, Seconds>();
  for (const l of input.paidLeave ?? []) {
    if (inPeriod(l.date)) leaveByDate.set(l.date, (leaveByDate.get(l.date) ?? 0) + l.seconds);
  }
  const paidLeaveSeconds = [...leaveByDate.values()].reduce((a, b) => a + b, 0);

  let classes = new Map<LocalDate, DayClass>();
  let flex: FlexResult | null = null;
  let flexOvertime = 0;

  switch (workSystem.kind) {
    case "fixed": {
      classes = classifyFixed({ period, weekStart, countable, scheduled, rulesOn });
      break;
    }
    case "monthly_variable": {
      const r = classifyMonthlyVariable({ period, weekStart, countable, scheduled, rulesOn, dayContext });
      classes = r.classes;
      warnings.push(...r.warnings);
      break;
    }
    case "flex": {
      const rules = rulesOn(period.end);
      const { settlement } = workSystem;
      if (settlement.months < 1 || settlement.months > rules.flex.maxSettlementMonths) {
        throw new RangeError(`flex settlement of ${settlement.months} months is not allowed on ${period.end}`);
      }
      if (
        settlement.index < 0 ||
        settlement.index >= settlement.months ||
        settlement.prior.length !== settlement.index
      ) {
        throw new RangeError("flex settlement index and prior months do not match");
      }
      const weeklyLimit = settlement.months === 1 ? rules.weeklyLimit : rules.flexMultiMonthWeeklyLimit;
      const computed = calculateFlexMonth({
        settlement,
        frameBasis: workSystem.frameBasis,
        ...(workSystem.settlementContractSeconds !== undefined
          ? { settlementContractSeconds: workSystem.settlementContractSeconds }
          : {}),
        ...(workSystem.contractSeconds !== undefined ? { contractSeconds: workSystem.contractSeconds } : {}),
        ...(workSystem.carriedShortageSeconds !== undefined
          ? { carriedShortageSeconds: workSystem.carriedShortageSeconds }
          : {}),
        calendarDays: workSystem.activeCalendarDays ?? periodDays(period),
        averageCalendarDays: workSystem.averageCalendarDays ?? periodDays(period),
        scheduledWorkdays: periodDates.filter((d) => !dayContext(d).scheduledHoliday).length,
        weeklyLimit,
        dailyLimit: rules.dailyLimit,
        multiMonthWeeklyAverageLimit: rules.flex.multiMonthWeeklyAverageLimit,
        actualSeconds: periodDates.reduce((s, d) => s + countable(d), 0),
        leaveSeconds:
          paidLeaveSeconds +
          (input.contractCredits ?? []).filter((c) => inPeriod(c.date)).reduce((sum, c) => sum + c.seconds, 0),
        lastDate: period.end,
      });
      flex = computed.result;
      flexOvertime = computed.overtimeSeconds;
      warnings.push(...computed.warnings);
      break;
    }
  }

  const days: DayResult[] = periodDates.map((date) => toDayResult(date, measures.get(date), classes.get(date)));

  if (workSystem.kind === "fixed") {
    for (const day of days) {
      const schedule = dayContext(day.date).schedule;
      if (!schedule || day.withinScheduledSeconds === 0) continue;
      const intersection = overlapWithAll(day.workIntervals, {
        start: atLocalTime(day.date, schedule.start, tzOffset),
        end: atLocalTime(day.date, schedule.end, tzOffset),
      });
      // LL-4.6 remains a quantity-based classification. Do not guess company rules:
      // an amount larger than actual work inside its stated time band needs review.
      if (day.withinScheduledSeconds > intersection)
        warnings.push({
          code: "schedule_classification_requires_review",
          date: day.date,
          detail: { withinScheduledSeconds: day.withinScheduledSeconds, scheduledWindowWorkedSeconds: intersection },
        });
    }
  }

  let overtime: Seconds;
  let over60 = 0;
  if (workSystem.kind === "flex") {
    overtime = flexOvertime;
    const threshold = rulesOn(period.end).overtimePremiumThreshold;
    if (threshold !== null) over60 = Math.max(0, overtime - threshold);
  } else {
    // 時間外は日付順に積み上がるので、60時間を超えた日以降の分を数える。
    // 改正の施行日より前の日の分は対象にしない
    overtime = 0;
    let premiumEligibleOvertime = 0;
    for (const d of days) {
      const t = rulesOn(d.date).overtimePremiumThreshold;
      overtime += d.overtimeSeconds;
      if (t !== null) {
        // H21基発0529001第2・1(2): 2010施行跨月は施行日から累計する。
        // 未適用日の時間外を、対象になった日の60h閾値へ持ち込まない。
        const before = premiumEligibleOvertime;
        premiumEligibleOvertime += d.overtimeSeconds;
        over60 += Math.max(0, premiumEligibleOvertime - t) - Math.max(0, before - t);
      }
    }
  }

  const sum = (f: (d: DayResult) => number) => days.reduce((s, d) => s + f(d), 0);
  const worked = sum((d) => d.workedSeconds);
  const legalHoliday = sum((d) => d.legalHolidaySeconds);
  const totals: PeriodTotals = {
    workedSeconds: worked,
    statutorySeconds: Math.max(0, worked - legalHoliday - overtime),
    ...(workSystem.kind === "flex" && overtime > worked - legalHoliday
      ? { deferredOvertimeSeconds: overtime - worked + legalHoliday }
      : {}),
    withinScheduledSeconds: sum((d) => d.withinScheduledSeconds),
    extraWithinStatutorySeconds: sum((d) => d.extraWithinStatutorySeconds),
    overtimeSeconds: overtime,
    overtimeOver60hSeconds: over60,
    lateNightSeconds: sum((d) => d.lateNightSeconds),
    legalHolidaySeconds: legalHoliday,
    paidLeaveSeconds,
  };

  return { period, workSystem: workSystem.kind, days, totals, flex, warnings };
}

function toDayResult(date: LocalDate, m: DayMeasure | undefined, c: DayClass | undefined): DayResult {
  return {
    date,
    workedSeconds: m?.workedSeconds ?? 0,
    legalHolidaySeconds: m?.legalHolidaySeconds ?? 0,
    lateNightSeconds: m?.lateNightSeconds ?? 0,
    recordedBreakSeconds: m?.recordedBreakSeconds ?? 0,
    deductedBreakSeconds: m?.deductedBreakSeconds ?? 0,
    withinScheduledSeconds: c?.withinScheduledSeconds ?? 0,
    extraWithinStatutorySeconds: c?.extraWithinStatutorySeconds ?? 0,
    overtimeSeconds: c?.overtimeSeconds ?? 0,
    workIntervals: m?.workIntervals ?? [],
  };
}
