import { addDays, type LocalDate, type Seconds, weekday, type Weekday } from "@kumibase/datetime";

import type { DaySchedule } from "./types.ts";

export type DayClass = {
  withinScheduledSeconds: Seconds;
  extraWithinStatutorySeconds: Seconds;
  overtimeSeconds: Seconds;
};

export function scheduledSeconds(schedule: DaySchedule | undefined): Seconds {
  if (!schedule) return 0;
  return Math.max(0, schedule.end - schedule.start - schedule.breakSeconds);
}

export function weekStartOf(date: LocalDate, weekStart: Weekday): LocalDate {
  return addDays(date, -((weekday(date) - weekStart + 7) % 7));
}

export type ClassifyParams = {
  /** 判定する日(古い順)。週の判定のため、期間の前の日を含めてよい */
  dates: readonly LocalDate[];
  countable: (date: LocalDate) => Seconds;
  scheduled: (date: LocalDate) => Seconds;
  dailyThreshold: (date: LocalDate) => Seconds;
  /** 週を識別するキー。同じキーの日を1週として累計する */
  weekKey: (date: LocalDate) => string;
  weeklyThreshold: (weekKey: string) => Seconds;
};

/**
 * 日 → 週の順に法定時間外労働を判定する(固定時間制・変形労働時間制で共通)。
 *
 * 1. 日: 1日のしきい値を超えた分を時間外とする
 * 2. 週: 日の判定で時間外とした分を除いて週の累計をとり、しきい値を超えた日に、超えた分を時間外とする
 *
 * 週の超過分は、まず法定内残業から、次に所定内から振り替える。
 * 累計は日付順にとるので、ある日の判定はそれより後の日の労働に左右されない。
 */
export function classifyDaysAndWeeks(p: ClassifyParams): Map<LocalDate, DayClass> {
  const classified = new Map<LocalDate, DayClass>();
  const capacity = new Map<string, Seconds>();
  for (const date of p.dates) {
    const week = p.weekKey(date);
    const remaining = capacity.get(week) ?? p.weeklyThreshold(week);
    const worked = p.countable(date);
    const dailyEligible = Math.min(worked, p.dailyThreshold(date));
    // 週の枠を使えるのは、まだ日の時間外になっていない実労働だけ。
    const ordinary = Math.min(dailyEligible, Math.max(0, remaining));
    capacity.set(week, Math.max(0, remaining - dailyEligible));
    const contracted = Math.min(ordinary, p.scheduled(date));
    classified.set(date, {
      withinScheduledSeconds: contracted,
      extraWithinStatutorySeconds: ordinary - contracted,
      overtimeSeconds: worked - ordinary,
    });
  }
  return classified;
}

/**
 * 変形期間の総枠を超えた分を、期間の最後の日から遡って時間外に振り替える。
 * (日・週で時間外とした分は総枠の判定から除く)
 */
export function applyPeriodFrame(
  classes: Map<LocalDate, DayClass>,
  periodDates: readonly LocalDate[],
  frame: Seconds,
): Seconds {
  let remaining = frame;
  let reclassified = 0;
  // 日付順に期間枠を配分する。枠が尽きた後の実働は、既存の日・週時間外と二重計上しない。
  for (const date of periodDates) {
    const previous = classes.get(date);
    if (!previous) continue;
    const eligible = previous.withinScheduledSeconds + previous.extraWithinStatutorySeconds;
    const ordinary = Math.min(eligible, Math.max(0, remaining));
    remaining -= ordinary;
    const contracted = Math.min(previous.withinScheduledSeconds, ordinary);
    reclassified += eligible - ordinary;
    classes.set(date, {
      withinScheduledSeconds: contracted,
      extraWithinStatutorySeconds: ordinary - contracted,
      overtimeSeconds: previous.overtimeSeconds + eligible - ordinary,
    });
  }
  return reclassified;
}
