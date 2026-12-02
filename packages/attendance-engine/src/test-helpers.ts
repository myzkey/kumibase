import { HOUR, type LocalDate, MINUTE, toEpochDay, weekday } from "@kumibase/datetime";
import { createJpRules, JST_OFFSET, type LawProfile } from "@kumibase/jp";

import {
  calculate,
  type CalculationInput,
  type DayContext,
  type DaySchedule,
  type Punch,
  type PunchKind,
} from "./index.ts";

export const LARGE: LawProfile = { sme: false, specialMeasureWorkplace: false };
export const SME: LawProfile = { sme: true, specialMeasureWorkplace: false };

/** "2026-04-01 09:00" または "2026-04-01 09:00:30" (JST) をエポック秒に */
export function jst(text: string): number {
  const [date, time] = text.split(" ") as [LocalDate, string];
  const [h, m, sec = 0] = time.split(":").map(Number) as [number, number, number?];
  return toEpochDay(date) * 86400 - JST_OFFSET + h * HOUR + m * MINUTE + sec;
}

export function p(kind: PunchKind, text: string): Punch {
  return { kind, at: jst(text) };
}

/** 出勤・退勤(と任意の休憩)の打刻を作る。終了が開始より前なら翌日とみなす */
export function work(date: LocalDate, from: string, to: string, breaks: [string, string][] = []): Punch[] {
  const next = (t: string, base: string) => (t < base ? nextDay(date) : date);
  const out: Punch[] = [p("clock_in", `${date} ${from}`)];
  for (const [bs, be] of breaks) {
    out.push(p("break_start", `${next(bs, from)} ${bs}`), p("break_end", `${next(be, from)} ${be}`));
  }
  out.push(p("clock_out", `${next(to, from)} ${to}`));
  return out;
}

function nextDay(date: LocalDate): LocalDate {
  const d = new Date((toEpochDay(date) + 1) * 86400000);
  return d.toISOString().slice(0, 10);
}

export const STANDARD_SCHEDULE: DaySchedule = { start: 9 * HOUR, end: 18 * HOUR, breakSeconds: HOUR };

/**
 * 日曜が法定休日、土曜が所定休日、平日は 9:00-18:00(休憩1時間)の暦。
 * overrides で日ごとに差し替えられる。
 */
export function calendar(
  overrides: Record<LocalDate, Partial<DayContext>> = {},
  schedule: DaySchedule | null = STANDARD_SCHEDULE,
) {
  return (date: LocalDate): DayContext => {
    const wd = weekday(date);
    const base: DayContext =
      wd === 0
        ? { legalHoliday: true, scheduledHoliday: true }
        : wd === 6
          ? { legalHoliday: false, scheduledHoliday: true }
          : { legalHoliday: false, scheduledHoliday: false, ...(schedule ? { schedule } : {}) };
    return { ...base, ...overrides[date] };
  };
}

export const h = (n: number) => n * HOUR;
export const m = (n: number) => n * MINUTE;

/** 日本の法令・JST・日曜起算で集計する(テスト用) */
export function calc(
  input: Omit<CalculationInput, "rules" | "timeZoneOffset" | "weekStart"> & {
    profile: LawProfile;
    weekStart?: CalculationInput["weekStart"];
  },
) {
  const { profile, weekStart, ...rest } = input;
  return calculate({
    ...rest,
    rules: createJpRules(profile).workingTime,
    timeZoneOffset: JST_OFFSET,
    weekStart: weekStart ?? 0,
  });
}

/** 開始と終了を秒まで指定した勤務 */
export function span(from: string, to: string): Punch[] {
  return [p("clock_in", from), p("clock_out", to)];
}
