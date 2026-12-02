import { createJpRules } from "@kumibase/jp";
import { describe, expect, it } from "vitest";

import { calculateFlexMonth } from "./flex.ts";
import { calculate } from "./index.ts";
import type { FlexMonthSummary, Punch } from "./types.ts";

const hour = 3600;
const jst = (date: string, seconds: number) => Date.parse(`${date}T00:00:00+09:00`) / 1000 + seconds;
const random = (initial: number) => {
  let state = initial;
  return (range: number) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return state % range;
  };
};
const rules = createJpRules({ sme: false, specialMeasureWorkplace: false }).workingTime;

it("労基法32条: 日・週の独立した超過量の式で400勤務月を検証する", () => {
  const draw = random(20261202);
  for (let example = 0; example < 400; example++) {
    const punches: Punch[] = [];
    const weeks = new Map<string, { actual: number; dailyOver: number; base: number }>();
    let worked = 0;
    for (let day = 1; day <= 31; day++) {
      const date = `2026-01-${String(day).padStart(2, "0")}`;
      const midnight = Date.parse(`${date}T00:00:00Z`);
      const weekday = new Date(midnight).getUTCDay();
      if (weekday === 0) continue;
      const seconds = draw(12 * hour + 1);
      if (seconds === 0) continue;
      punches.push(
        { kind: "clock_in", at: jst(date, 7 * hour) },
        { kind: "clock_out", at: jst(date, 7 * hour + seconds) },
      );
      const key = new Date(midnight - weekday * 86400000).toISOString().slice(0, 10);
      const week = weeks.get(key) ?? { actual: 0, dailyOver: 0, base: 0 };
      week.actual += seconds;
      week.dailyOver += seconds > 8 * hour ? seconds - 8 * hour : 0;
      week.base += Math.min(seconds, 8 * hour);
      weeks.set(key, week);
      worked += seconds;
    }
    const expected = [...weeks.values()].reduce(
      (sum, week) => sum + week.dailyOver + Math.max(0, week.base - 40 * hour),
      0,
    );
    const result = calculate({
      period: { start: "2026-01-01", end: "2026-01-31" },
      rules,
      timeZoneOffset: 9 * hour,
      weekStart: 0,
      workSystem: { kind: "fixed" },
      punches: punches.toReversed(),
      dayContext: (date) => ({
        legalHoliday: new Date(`${date}T00:00:00Z`).getUTCDay() === 0,
        scheduledHoliday: false,
        schedule: { start: 7 * hour, end: 15 * hour, breakSeconds: 0 },
      }),
    });
    expect(result.totals.overtimeSeconds, String(example)).toBe(expected);
    expect(result.totals.workedSeconds).toBe(worked);
    expect(result.totals.statutorySeconds + result.totals.overtimeSeconds).toBe(worked);
    expect(result.totals.overtimeOver60hSeconds).toBe(Math.max(0, expected - 60 * hour));
  }
});

it("法34・35・37条: 秒ごとの別モデルで休憩・深夜・暦日休日を120例検証する", () => {
  const draw = random(3417);
  for (let example = 0; example < 120; example++) {
    const start = jst("2026-01-10", draw(24 * hour));
    const duration = 2 * hour + draw(34 * hour);
    const breakStart = start + Math.floor(duration / 3);
    const breakEnd = breakStart + Math.min(2700, Math.floor(duration / 4));
    const punches: Punch[] = [
      { kind: "clock_in", at: start },
      { kind: "break_start", at: breakStart },
      { kind: "break_end", at: breakEnd },
      { kind: "clock_out", at: start + duration },
    ];
    let worked = 0,
      night = 0,
      holiday = 0;
    for (let second = start; second < start + duration; second++) {
      if (second >= breakStart && second < breakEnd) continue;
      worked++;
      const local = new Date((second + 9 * hour) * 1000);
      if (local.getUTCDay() === 0) holiday++;
      if (local.getUTCHours() >= 22 || local.getUTCHours() < 5) night++;
    }
    const result = calculate({
      period: { start: "2026-01-01", end: "2026-01-31" },
      rules,
      timeZoneOffset: 9 * hour,
      weekStart: 0,
      workSystem: { kind: "fixed" },
      punches,
      options: { autoDeductBreakShortfall: true },
      dayContext: (date) => ({
        legalHoliday: new Date(`${date}T00:00:00Z`).getUTCDay() === 0,
        scheduledHoliday: false,
      }),
    });
    expect(result.totals).toMatchObject({
      workedSeconds: worked,
      legalHolidaySeconds: holiday,
      lateNightSeconds: night,
    });
    expect(result.days.reduce((sum, day) => sum + day.deductedBreakSeconds, 0)).toBe(0);
  }
}, 20000);

describe("厚労省フレックス手引きの清算期間全体の式", () => {
  for (const count of [1, 2, 3])
    it(`${count}月清算を500例、期間総枠と月平均50時間の大きい超過量で検証する`, () => {
      const draw = random(count * 323);
      for (let example = 0; example < 500; example++) {
        const prior: FlexMonthSummary[] = [];
        let totalActual = 0,
          monthlyOver = 0,
          calendarDays = 0,
          overtime = 0;
        for (let index = 0; index < count; index++) {
          const days = [30, 31, 30][index]!;
          const actual = draw(280 * hour);
          totalActual += actual;
          calendarDays += days;
          monthlyOver += Math.max(0, actual - Math.floor((50 * hour * days) / 7));
          const result = calculateFlexMonth({
            settlement: { months: count, index, prior: [...prior] },
            frameBasis: "statutory",
            calendarDays: days,
            scheduledWorkdays: 20,
            weeklyLimit: 40 * hour,
            dailyLimit: 8 * hour,
            multiMonthWeeklyAverageLimit: 50 * hour,
            actualSeconds: actual,
            leaveSeconds: 8 * hour,
            lastDate: ["2026-04-30", "2026-05-31", "2026-06-30"][index]!,
          });
          overtime += result.overtimeSeconds;
          prior.push(result.result.summary);
        }
        const frame = Math.floor((40 * hour * calendarDays) / 7);
        expect(prior.reduce((sum, month) => sum + month.legalFrameSeconds, 0)).toBe(frame);
        expect(overtime).toBe(
          count === 1 ? Math.max(0, totalActual - frame) : Math.max(monthlyOver, totalActual - frame),
        );
      }
    });
});

it("昭63基発1: 変形制の日・週・期間の独立した超過量を200勤務月で照合する", () => {
  const draw = random(322);
  for (let example = 0; example < 200; example++) {
    const punches: Punch[] = [];
    const planned = new Map<string, number>();
    const weeks = new Map<number, { daily: number; eligible: number; scheduled: number }>();
    let actual = 0;
    for (let day = 1; day <= 30; day++) {
      const date = `2026-04-${String(day).padStart(2, "0")}`;
      const scheduled = (6 + draw(6)) * hour;
      const worked = draw(13 * hour);
      planned.set(date, scheduled);
      if (worked)
        punches.push(
          { kind: "clock_in", at: jst(date, 6 * hour) },
          { kind: "clock_out", at: jst(date, 6 * hour + worked) },
        );
      // 4/1は水曜。製品制約の端数週を、このテストでも明示的に期間端で切る。
      const key = Math.floor((day + 2) / 7);
      const week = weeks.get(key) ?? { daily: 0, eligible: 0, scheduled: 0 };
      const daily = Math.max(0, worked - Math.max(8 * hour, scheduled));
      week.daily += daily;
      week.eligible += worked - daily;
      week.scheduled += scheduled;
      weeks.set(key, week);
      actual += worked;
    }
    const dayAndWeek = [...weeks.values()].reduce(
      (total, week) => total + week.daily + Math.max(0, week.eligible - Math.max(40 * hour, week.scheduled)),
      0,
    );
    const expected = dayAndWeek + Math.max(0, actual - dayAndWeek - Math.floor((40 * hour * 30) / 7));
    const result = calculate({
      period: { start: "2026-04-01", end: "2026-04-30" },
      rules,
      timeZoneOffset: 9 * hour,
      weekStart: 0,
      workSystem: { kind: "monthly_variable" },
      punches,
      dayContext: (date) => ({
        legalHoliday: false,
        scheduledHoliday: false,
        schedule: { start: 6 * hour, end: 6 * hour + (planned.get(date) ?? 8 * hour), breakSeconds: 0 },
      }),
    });
    expect(result.totals.overtimeSeconds, String(example)).toBe(expected);
    expect(result.totals.workedSeconds).toBe(actual);
  }
});

it("厚労省フレックス手引き14〜16頁: 4〜6月220/180/140時間の時間外は合計20時間", () => {
  const prior: FlexMonthSummary[] = [];
  const overtime: number[] = [];
  for (const [index, actual] of [220, 180, 140].entries()) {
    const result = calculateFlexMonth({
      settlement: { months: 3, index, prior: [...prior] },
      frameBasis: "statutory",
      calendarDays: [30, 31, 30][index]!,
      scheduledWorkdays: 20,
      weeklyLimit: 40 * hour,
      dailyLimit: 8 * hour,
      multiMonthWeeklyAverageLimit: 50 * hour,
      actualSeconds: actual * hour,
      leaveSeconds: 0,
      lastDate: ["2026-04-30", "2026-05-31", "2026-06-30"][index]!,
    });
    prior.push(result.result.summary);
    overtime.push(result.overtimeSeconds);
  }
  // 手引きの小数1桁表示は期待値にしない。最初の月は整数秒の771428秒を超えた20572秒。
  expect(overtime).toEqual([20572, 0, 51428]);
  expect(prior.reduce((sum, month) => sum + month.legalFrameSeconds, 0)).toBe(520 * hour);
  expect(overtime.reduce((sum, seconds) => sum + seconds, 0)).toBe(20 * hour);
});

it("32条の3: 複月の所定総量が清算期間の法定枠を超える場合は警告して枠内に制限する", () => {
  const first = calculateFlexMonth({
    settlement: { months: 2, index: 0, prior: [] },
    frameBasis: "statutory",
    calendarDays: 30,
    scheduledWorkdays: 20,
    weeklyLimit: 40 * hour,
    dailyLimit: 8 * hour,
    multiMonthWeeklyAverageLimit: 50 * hour,
    actualSeconds: 0,
    leaveSeconds: 0,
    lastDate: "2026-04-30",
    settlementContractSeconds: 400 * hour,
  });
  const final = calculateFlexMonth({
    settlement: { months: 2, index: 1, prior: [first.result.summary] },
    frameBasis: "statutory",
    calendarDays: 31,
    scheduledWorkdays: 20,
    weeklyLimit: 40 * hour,
    dailyLimit: 8 * hour,
    multiMonthWeeklyAverageLimit: 50 * hour,
    actualSeconds: 0,
    leaveSeconds: 0,
    lastDate: "2026-05-31",
    settlementContractSeconds: 400 * hour,
  });
  expect(final.warnings).toContainEqual({
    code: "flex_frame_exceeds_legal",
    date: "2026-05-31",
    detail: { contractSeconds: 400 * hour, legalFrameSeconds: 1254857 },
  });
  expect(final.result.shortageSeconds).toBe(1254857);
});
