import { eachDate, HOUR, periodOf, weekday } from "@kumibase/datetime";
import { describe, expect, it } from "vitest";

import { calculate, type CalculationInput } from "./index.ts";
import { calendar, calc, LARGE, work } from "./test-helpers.ts";

const businessDays = (start: string, end: string) =>
  eachDate(start, end).filter((date) => ![0, 6].includes(weekday(date)));
describe("独立再監査：施行境界と不正な数量", () => {
  it("[LL-7.1] 2010施行をまたぐ月度は施行日前72hを60h閾値に使わず、施行後10hは割増区分0h", () => {
    // 基発0529001第2・1(2)、PDFp4：施行日から累計して60hに達した後。
    // https://www.mhlw.go.jp/content/11200000/tp1216-1j.pdf
    const before = businessDays("2010-03-16", "2010-03-31").flatMap((date) => work(date, "09:00", "23:00"));
    const after = businessDays("2010-04-01", "2010-04-07").flatMap((date) =>
      work(date, "09:00", "20:00", [["12:00", "13:00"]]),
    );
    const result = calc({
      period: periodOf(2010, 4, 15),
      profile: LARGE,
      workSystem: { kind: "fixed" },
      punches: [...before, ...after],
      dayContext: calendar(),
    });
    expect(result.totals.overtimeSeconds).toBe(82 * HOUR);
    expect(result.totals.overtimeOver60hSeconds).toBe(0);
  });
  it("[LL-7.1] 2010施行後60hちょうどと1秒超を、施行前実績とは独立に比較する", () => {
    const dates = businessDays("2010-04-01", "2010-04-15");
    const before = work("2010-03-31", "09:00", "23:00");
    const after = dates.slice(0, 10).flatMap((date) => work(date, "09:00", "23:00"));
    const result = (seconds: string) =>
      calc({
        period: periodOf(2010, 4, 15),
        profile: LARGE,
        workSystem: { kind: "fixed" },
        punches: [...before, ...after, ...work(dates[10]!, "09:00", seconds)],
        dayContext: calendar(),
      });
    expect(result("17:00").totals.overtimeOver60hSeconds).toBe(0);
    expect(result("17:00:01").totals.overtimeOver60hSeconds).toBe(1);
  });
  it.each([NaN, Infinity, -Infinity, 0.5])("非有限/小数の打刻秒 %s を正常な0hの結果として返さない", (at) => {
    const input: CalculationInput = {
      period: periodOf(2026, 4, 0),
      rules: {
        on: () => ({
          dailyLimit: 28800,
          weeklyLimit: 144000,
          flexMultiMonthWeeklyLimit: 144000,
          lateNight: { start: 79200, end: 18000 },
          breaks: [],
          overtimePremiumThreshold: 216000,
          flex: { maxSettlementMonths: 3, multiMonthWeeklyAverageLimit: 180000 },
        }),
      },
      timeZoneOffset: 32400,
      weekStart: 1,
      workSystem: { kind: "fixed" },
      punches: [{ kind: "clock_in", at }],
      dayContext: () => ({ legalHoliday: false, scheduledHoliday: false }),
    };
    expect(() => calculate(input)).toThrow(RangeError);
  });
});

describe("独立再監査：勤務帰属と前月週の不完全データ", () => {
  it("[LL-11.5] 月末勤務の翌月退勤時に発見した未終了休憩を、始業月の警告から落とさない", () => {
    const punches = [
      ...work("2026-04-30", "23:00", "04:00").slice(0, 1),
      { kind: "break_start" as const, at: Date.UTC(2026, 4, 1, 2 - 9) / 1000 },
      { kind: "clock_out" as const, at: Date.UTC(2026, 4, 1, 4 - 9) / 1000 },
    ];
    const result = calc({
      period: periodOf(2026, 4, 0),
      profile: LARGE,
      workSystem: { kind: "fixed" },
      punches,
      dayContext: calendar(),
    });
    expect(result.totals.workedSeconds).toBe(3 * HOUR);
    expect(result.warnings).toContainEqual(expect.objectContaining({ code: "break_not_ended", date: "2026-04-30" }));
  });
  it("[LL-4.3] 月初と同じ週の前月未退勤を隠さず、週40h判定の入力不備を伝える", () => {
    const punches = [
      ...work("2026-03-30", "09:00", "18:00").slice(0, 1),
      ...["2026-03-31", "2026-04-01", "2026-04-02", "2026-04-03", "2026-04-04"].flatMap((date) =>
        work(date, "09:00", "18:00", [["12:00", "13:00"]]),
      ),
    ];
    const result = calc({
      period: periodOf(2026, 4, 0),
      profile: LARGE,
      workSystem: { kind: "fixed" },
      punches,
      dayContext: calendar(),
    });
    expect(result.warnings).toContainEqual(expect.objectContaining({ code: "missing_clock_out", date: "2026-03-30" }));
    expect(result.totals.workedSeconds).toBe(32 * HOUR);
  });
});

describe("独立再監査：設定不備を正常な集計にしない", () => {
  const base = (): CalculationInput => ({
    period: periodOf(2026, 4, 0),
    timeZoneOffset: 32400,
    weekStart: 1,
    workSystem: { kind: "fixed" },
    punches: [],
    dayContext: calendar(),
    rules: {
      on: () => ({
        dailyLimit: 28800,
        weeklyLimit: 144000,
        flexMultiMonthWeeklyLimit: 144000,
        lateNight: { start: 79200, end: 18000 },
        breaks: [],
        overtimePremiumThreshold: 216000,
        flex: { maxSettlementMonths: 3, multiMonthWeeklyAverageLimit: 180000 },
      }),
    },
  });
  it("逆転した集計期間を正常な0hにしない", () => {
    expect(() => calculate({ ...base(), period: { start: "2026-04-30", end: "2026-04-01" } })).toThrow(RangeError);
  });
  it.each([-1, NaN, Infinity, 0.5])("有給みなし秒 %s の不正な数量を拒否する", (seconds) => {
    expect(() => calculate({ ...base(), paidLeave: [{ date: "2026-04-01", seconds }] })).toThrow(RangeError);
  });
  it.each([
    { start: 32400, end: 64800, breakSeconds: NaN },
    { start: 32400, end: 64800, breakSeconds: -1 },
    { start: 32400, end: 64800, breakSeconds: 32401 },
  ])("不正な所定 %j でNaNや負の分類を作らない", (schedule) => {
    expect(() =>
      calculate({ ...base(), dayContext: () => ({ legalHoliday: false, scheduledHoliday: false, schedule }) }),
    ).toThrow(RangeError);
  });
  it("非有限の法定閾値を拒否する", () => {
    const input = base(),
      rules = input.rules.on("2026-04-01");
    expect(() => calculate({ ...input, rules: { on: () => ({ ...rules, dailyLimit: NaN }) } })).toThrow(RangeError);
  });
  it("小数のフレックス清算月数を制度として受理しない", () => {
    expect(() =>
      calculate({
        ...base(),
        workSystem: { kind: "flex", frameBasis: "statutory", settlement: { months: 1.5, index: 0, prior: [] } },
      }),
    ).toThrow(RangeError);
  });
});

it("[LL-3.1] 全暦日の休憩で区間が途切れても、再開日の早朝深夜と法定休日の秒を落とさない", () => {
  // 4/30 23:00〜5/2 01:00のうち5/1全日が記録済み休憩。
  // 労働区間は4/30 23〜24時と5/2 00〜01時の各1h。どちらも22〜5時に含まれる。
  const input: CalculationInput = {
    period: periodOf(2026, 4, 0),
    timeZoneOffset: 32400,
    weekStart: 1,
    workSystem: { kind: "fixed" },
    punches: [
      { kind: "clock_in", at: Date.UTC(2026, 3, 30, 23 - 9) / 1000 },
      { kind: "break_start", at: Date.UTC(2026, 4, 1, 0 - 9) / 1000 },
      { kind: "break_end", at: Date.UTC(2026, 4, 2, 0 - 9) / 1000 },
      { kind: "clock_out", at: Date.UTC(2026, 4, 2, 1 - 9) / 1000 },
    ],
    dayContext: (date) => ({ legalHoliday: date === "2026-05-02", scheduledHoliday: date === "2026-05-02" }),
    rules: {
      on: () => ({
        dailyLimit: 28800,
        weeklyLimit: 144000,
        flexMultiMonthWeeklyLimit: 144000,
        lateNight: { start: 79200, end: 18000 },
        breaks: [],
        overtimePremiumThreshold: 216000,
        flex: { maxSettlementMonths: 3, multiMonthWeeklyAverageLimit: 180000 },
      }),
    },
  };
  const result = calculate(input);
  expect(result.totals.workedSeconds).toBe(7200);
  expect(result.totals.legalHolidaySeconds).toBe(3600);
  expect(result.totals.lateNightSeconds).toBe(7200);
});

it("[LL-7.2] 中小2023の施行跨月は参考値を確定判定にせず、未確認経過措置の警告を必ず返す", () => {
  const before = businessDays("2023-03-16", "2023-03-31").flatMap((date) => work(date, "09:00", "23:00"));
  const after = businessDays("2023-04-03", "2023-04-07").flatMap((date) =>
    work(date, "09:00", "20:00", [["12:00", "13:00"]]),
  );
  const result = calc({
    period: periodOf(2023, 4, 15),
    profile: { sme: true, specialMeasureWorkplace: false },
    workSystem: { kind: "fixed" },
    punches: [...before, ...after],
    dayContext: calendar(),
  });
  expect(result.warnings).toContainEqual(
    expect.objectContaining({ code: "overtime_premium_transition_requires_review", date: "2023-04-01" }),
  );
});

it("[LL-4.6] 時間数だけの所定内が実在する所定時間帯の労働を超えると警告し、会社規程未確認の正常締めを防ぐ", () => {
  const input = {
    period: periodOf(2026, 4, 0),
    profile: LARGE,
    workSystem: { kind: "fixed" as const },
    dayContext: calendar(),
  };
  const late = calc({ ...input, punches: work("2026-04-01", "10:00", "19:00", [["12:00", "13:00"]]) });
  expect(late.days.find((day) => day.date === "2026-04-01")!.withinScheduledSeconds).toBe(8 * HOUR);
  expect(late.warnings).toContainEqual(
    expect.objectContaining({
      code: "schedule_classification_requires_review",
      date: "2026-04-01",
      detail: { withinScheduledSeconds: 8 * HOUR, scheduledWindowWorkedSeconds: 7 * HOUR },
    }),
  );
  const ordinary = calc({ ...input, punches: work("2026-04-01", "09:00", "19:00", [["12:00", "13:00"]]) });
  expect(ordinary.totals.overtimeSeconds).toBe(HOUR);
  expect(ordinary.warnings.some((w) => w.code === "schedule_classification_requires_review")).toBe(false);
});
