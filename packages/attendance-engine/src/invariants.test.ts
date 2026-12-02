import { createJpRules } from "@kumibase/jp";
import { describe, expect, it } from "vitest";

import { calculate, type CalculationInput, type DayContext, type Punch, type WorkingTimeRules } from "./index.ts";

const HOUR = 3600;
const JST = 9 * HOUR;
const local = (date: string, time = "00:00:00") => Date.parse(`${date}T${time}+09:00`) / 1000;
const randomFrom = (initial: number) => {
  let seed = initial;
  return (limit: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % limit;
  };
};
const rules = (() => {
  const value: WorkingTimeRules = structuredClone(
    createJpRules({ sme: true, specialMeasureWorkplace: false }).workingTime.on("2026-04-01"),
  );
  Object.freeze(value.lateNight);
  Object.freeze(value.flex);
  value.breaks.forEach((rule) => Object.freeze(rule));
  Object.freeze(value.breaks);
  return Object.freeze(value);
})();
const schedule = Object.freeze({ start: 9 * HOUR, end: 18 * HOUR, breakSeconds: HOUR });
const context = (date: string): DayContext => {
  const weekday = new Date(`${date}T12:00:00+09:00`).getUTCDay();
  return Object.freeze({
    legalHoliday: weekday === 0,
    scheduledHoliday: weekday === 0 || weekday === 6,
    ...(weekday !== 0 && weekday !== 6 ? { schedule } : {}),
  });
};
const freezePunches = (punches: Punch[]): readonly Punch[] =>
  Object.freeze(punches.map((punch) => Object.freeze(punch)));
const fixed = (
  period: { start: string; end: string },
  punches: readonly Punch[],
  dayContext = context,
): CalculationInput => ({
  period: Object.freeze(period),
  punches,
  dayContext,
  rules: { on: () => rules },
  timeZoneOffset: JST,
  weekStart: 1,
  workSystem: Object.freeze({ kind: "fixed" }),
  options: Object.freeze({ autoDeductBreakShortfall: false }),
});
const normalDay = (date: string): Punch[] => [
  { kind: "clock_in", at: local(date, "09:00:00") },
  { kind: "break_start", at: local(date, "12:00:00") },
  { kind: "break_end", at: local(date, "13:00:00") },
  { kind: "clock_out", at: local(date, "18:00:00") },
];

/**
 * 成立条件: 固定8h/40h、JST、月曜起算・日曜法定休日、各日1勤務で翌日にまたがらない。
 * 完結した原打刻を前週分も含め、同一の不変な規則/暦をすべての部分期間へ渡す。
 * 深夜は休日/時間外と重なる属性なので、workedの区分和へ足さない。
 * 月60h、フレックス/変形の期間超過、年休の分類加法性を一般化しない。
 */
describe("固定時間制の不変条件", () => {
  it("[LL-4.2] 固定seed300週を独立した日8h/週40h手計算と照合し、原本・決定性・量を保持する", () => {
    const next = randomFrom(20261201);
    for (let index = 0; index < 300; index++) {
      const durations = Array.from({ length: 7 }, () => next(12 * HOUR + 1));
      const punches = freezePunches(
        durations.flatMap((duration, i) =>
          duration === 0
            ? []
            : [
                { kind: "clock_in" as const, at: local(`2026-04-${String(6 + i).padStart(2, "0")}`, "08:00:00") },
                {
                  kind: "clock_out" as const,
                  at: local(`2026-04-${String(6 + i).padStart(2, "0")}`, "08:00:00") + duration,
                },
              ],
        ),
      );
      const input = fixed({ start: "2026-04-06", end: "2026-04-12" }, punches);
      const before = JSON.stringify({ period: input.period, punches, options: input.options, rules });
      const result = calculate(input);
      const nonHoliday = durations.slice(0, 6);
      // 日超過と、日8hで頭打ちした6日の合計の週超過。実装の分類結果から逆算しない。
      const overtime =
        nonHoliday.reduce((sum, duration) => sum + Math.max(0, duration - 8 * HOUR), 0) +
        Math.max(0, nonHoliday.reduce((sum, duration) => sum + Math.min(duration, 8 * HOUR), 0) - 40 * HOUR);
      expect(result.totals.workedSeconds).toBe(durations.reduce((sum, duration) => sum + duration, 0));
      expect(result.totals.overtimeSeconds).toBe(overtime);
      expect(result.totals.legalHolidaySeconds).toBe(durations[6]);
      expect(result.totals.statutorySeconds + result.totals.overtimeSeconds + result.totals.legalHolidaySeconds).toBe(
        result.totals.workedSeconds,
      );
      expect(result.totals.withinScheduledSeconds + result.totals.extraWithinStatutorySeconds).toBe(
        result.totals.statutorySeconds,
      );
      expect(Object.values(result.totals).every((value) => Number.isSafeInteger(value) && value >= 0)).toBe(true);
      expect(calculate(input)).toEqual(result);
      expect(calculate({ ...input, punches: punches.toReversed() })).toEqual(result);
      expect(JSON.stringify({ period: input.period, punches, options: input.options, rules })).toBe(before);
      const split = 1 + next(5);
      const left = calculate({
        ...input,
        period: { start: "2026-04-06", end: `2026-04-${String(5 + split).padStart(2, "0")}` },
      });
      const right = calculate({
        ...input,
        period: { start: `2026-04-${String(6 + split).padStart(2, "0")}`, end: "2026-04-12" },
      });
      // 原量の分割保存だけを検査。60h区分等の任意期間への分類加法性は主張しない。
      for (const key of ["workedSeconds", "legalHolidaySeconds", "lateNightSeconds"] as const) {
        expect(left.totals[key] + right.totals[key]).toBe(result.totals[key]);
      }
    }
  });

  it("[LL-4.3] [AT-007] 月・年・うるう日の境界でも週をリセットせず、土曜の8hを時間外にする", () => {
    const cases = [
      { dates: ["2026-04-27", "2026-04-28", "2026-04-29", "2026-04-30", "2026-05-01", "2026-05-02"], split: 4 },
      { dates: ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"], split: 4 },
      { dates: ["2028-02-28", "2028-02-29", "2028-03-01", "2028-03-02", "2028-03-03", "2028-03-04"], split: 2 },
    ];
    for (const { dates, split } of cases) {
      const punches = freezePunches(dates.flatMap(normalDay));
      const left = calculate(fixed({ start: dates[0]!, end: dates[split - 1]! }, punches));
      const right = calculate(fixed({ start: dates[split]!, end: dates.at(-1)! }, punches));
      // 独立勤務表: 6日×8h=48h。先頭5日40h、6日目の土曜だけ8hの週超過。
      expect(left.totals.workedSeconds).toBe(split * 8 * HOUR);
      expect(right.totals.workedSeconds).toBe((6 - split) * 8 * HOUR);
      expect(left.totals.overtimeSeconds).toBe(0);
      expect(right.days.find((day) => day.date === dates.at(-1))!.overtimeSeconds).toBe(8 * HOUR);
      expect(right.totals.overtimeSeconds).toBe(8 * HOUR);
      expect(left.totals.workedSeconds + right.totals.workedSeconds).toBe(48 * HOUR);
      expect(
        calculate({ ...fixed({ start: dates[split]!, end: dates.at(-1)! }, punches), punches: punches.toReversed() }),
      ).toEqual(right);
    }
  });
});

describe("日跨ぎの労働量と休日・深夜の交差", () => {
  it("[LL-2.1] [LL-3.1] [AT-009] 暦日休日と深夜の交差を秒集合から求め、二重加算せず保持する", () => {
    const cases = [
      {
        start: "2026-04-04",
        end: "2026-04-05",
        from: "20:00:00",
        to: "06:00:00",
        holiday: "2026-04-05",
        worked: 9,
        night: 6,
        holidayHours: 5,
        crossing: 4,
      },
      {
        start: "2026-04-05",
        end: "2026-04-06",
        from: "20:00:00",
        to: "06:00:00",
        holiday: "2026-04-05",
        worked: 9,
        night: 6,
        holidayHours: 4,
        crossing: 2,
      },
      {
        start: "2028-02-28",
        end: "2028-02-29",
        from: "22:00:00",
        to: "08:00:00",
        holiday: "2028-02-29",
        worked: 9,
        night: 6,
        holidayHours: 7,
        crossing: 4,
      },
      {
        start: "2026-12-31",
        end: "2027-01-01",
        from: "22:00:00",
        to: "06:00:00",
        holiday: "2027-01-01",
        worked: 7,
        night: 6,
        holidayHours: 5,
        crossing: 4,
      },
    ];
    for (const example of cases) {
      const start = local(example.start, example.from),
        end = local(example.end, example.to);
      // 20時始業は00:30〜01:30、22時始業は02:00〜03:00に実休憩を取る勤務表。
      const breakStart = local(example.end, example.from === "20:00:00" ? "00:30:00" : "02:00:00");
      const punches = freezePunches([
        { kind: "clock_in", at: start },
        { kind: "break_start", at: breakStart },
        { kind: "break_end", at: breakStart + HOUR },
        { kind: "clock_out", at: end },
      ]);
      const dayContext = (date: string): DayContext =>
        Object.freeze({ legalHoliday: date === example.holiday, scheduledHoliday: date === example.holiday });
      const input = fixed({ start: example.start, end: example.end }, punches, dayContext);
      const result = calculate(input);
      let worked = 0,
        night = 0,
        holiday = 0,
        crossing = 0;
      for (let second = start; second < end; second++) {
        if (second >= breakStart && second < breakStart + HOUR) continue;
        worked++;
        const clock = new Date((second + JST) * 1000);
        const isNight = clock.getUTCHours() >= 22 || clock.getUTCHours() < 5;
        const isHoliday = clock.toISOString().slice(0, 10) === example.holiday;
        if (isNight) night++;
        if (isHoliday) holiday++;
        if (isNight && isHoliday) crossing++;
      }
      expect({ worked, night, holiday, crossing }).toEqual({
        worked: example.worked * HOUR,
        night: example.night * HOUR,
        holiday: example.holidayHours * HOUR,
        crossing: example.crossing * HOUR,
      });
      expect(result.totals).toMatchObject({
        workedSeconds: worked,
        lateNightSeconds: night,
        legalHolidaySeconds: holiday,
        overtimeSeconds: 0,
      });
      expect(result.totals.statutorySeconds + holiday).toBe(worked);
      expect(night + holiday).toBeGreaterThan(worked); // 重なる属性を実労働へ単純加算しない。
      expect(calculate({ ...input, punches: punches.toReversed() })).toEqual(result);
    }
  });
});
