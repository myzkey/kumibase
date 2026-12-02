import { eachDate, HOUR, MINUTE, periodOf, toEpochDay, weekday } from "@kumibase/datetime";
import { describe, expect, it } from "vitest";

import { calculate, type DayContext, type Punch, type WorkingTimeRules } from "./index.ts";
import { calc, calendar, h, LARGE, SME, span, work } from "./test-helpers.ts";

describe("固定時間制", () => {
  const APRIL = periodOf(2026, 4, 0); // 2026-04-01(水)〜04-30

  function run(punches: Punch[], extra: Partial<Parameters<typeof calc>[0]> = {}) {
    return calc({
      period: APRIL,
      profile: LARGE,
      workSystem: { kind: "fixed" },
      punches,
      dayContext: calendar(),
      ...extra,
    });
  }

  it("[LL-7.1] 月60時間超は、超えた日以降の時間外を数える", () => {
    // 平日の4/1〜4/30 に毎日 9:00-22:00(休憩1時間) = 12時間、時間外4時間 × 22日 = 88時間
    const punches = Array.from({ length: 30 }, (_, i) => `2026-04-${String(i + 1).padStart(2, "0")}`)
      .filter((d) => ![0, 6].includes(new Date(d).getUTCDay()))
      .flatMap((d) => work(d, "09:00", "22:00", [["12:00", "13:00"]]));
    const r = run(punches);
    expect(r.totals.overtimeSeconds).toBe(h(88));
    expect(r.totals.overtimeOver60hSeconds).toBe(h(28));
  });

  it("[LL-7.2] 中小企業は2023年3月まで60時間超の区分がない", () => {
    const march = periodOf(2023, 3, 0);
    const punches = Array.from({ length: 31 }, (_, i) => `2023-03-${String(i + 1).padStart(2, "0")}`)
      .filter((d) => ![0, 6].includes(new Date(d).getUTCDay()))
      .flatMap((d) => work(d, "09:00", "22:00", [["12:00", "13:00"]]));
    const smeResult = calc({
      period: march,
      profile: SME,
      workSystem: { kind: "fixed" },
      punches,
      dayContext: calendar(),
    });
    expect(smeResult.totals.overtimeSeconds).toBeGreaterThan(h(60));
    expect(smeResult.totals.overtimeOver60hSeconds).toBe(0);
    const largeResult = calc({
      period: march,
      profile: LARGE,
      workSystem: { kind: "fixed" },
      punches,
      dayContext: calendar(),
    });
    expect(largeResult.totals.overtimeOver60hSeconds).toBeGreaterThan(0);
  });
});

describe("月60時間超の境界", () => {
  /**
   * 境界値と異常系。期待値は docs/domain/labor-law.md の各要件から導いている。
   */
  const APRIL = periodOf(2026, 4, 0);
  const fixed = (punches: Punch[], extra: Partial<Parameters<typeof calc>[0]> = {}) =>
    calc({ period: APRIL, profile: LARGE, workSystem: { kind: "fixed" }, punches, dayContext: calendar(), ...extra });

  const weekdaysOf = (start: string, end: string) =>
    eachDate(start, end).filter((d) => weekday(d) !== 0 && weekday(d) !== 6);

  it("[LL-7.1] 60時間ちょうどは60時間超に入らず、1秒超えると1秒", () => {
    // 1日4時間の時間外 × 15日 = 60時間
    const days = weekdaysOf("2026-04-01", "2026-04-30").slice(0, 15);
    const punches = days.flatMap((d) => work(d, "09:00", "22:00", [["12:00", "13:00"]]));
    expect(fixed(punches).totals).toMatchObject({ overtimeSeconds: h(60), overtimeOver60hSeconds: 0 });
    const extra = fixed([...punches, ...span("2026-04-25 10:00", "2026-04-25 18:00:01")]);
    expect(extra.totals.overtimeOver60hSeconds).toBe(1);
  });

  it("[LL-7.2] 中小2023施行跨月の参考値は対象期間だけ累計し、経過措置の確認まで警告で確定を止める", () => {
    // 中小企業・15日締めの 2023年4月度(3/16〜4/15)
    const period = periodOf(2023, 4, 15);
    const march = weekdaysOf("2023-03-16", "2023-03-31").flatMap((d) => work(d, "09:00", "23:00")); // 6時間の時間外 × 12日 = 72時間
    const april = weekdaysOf("2023-04-03", "2023-04-07").flatMap((d) =>
      work(d, "09:00", "20:00", [["12:00", "13:00"]]),
    ); // 2時間 × 5日 = 10時間
    const input = {
      period,
      workSystem: { kind: "fixed" as const },
      punches: [...march, ...april],
      dayContext: calendar(),
    };
    const sme = calc({ ...input, profile: SME });
    expect(sme.totals.overtimeSeconds).toBe(h(82));
    // 以前の10h期待は施行前72hを閾値へ混入していた。参考値と自動確定の可否を分ける。
    expect(sme.totals.overtimeOver60hSeconds).toBe(0);
    expect(sme.warnings).toContainEqual(
      expect.objectContaining({ code: "overtime_premium_transition_requires_review", date: "2023-04-01" }),
    );
    expect(calc({ ...input, profile: LARGE }).totals.overtimeOver60hSeconds).toBe(h(22));
  });
});

describe("規則の注入", () => {
  /**
   * エンジンが法域の値を内部に持たず、注入された規則だけで動くことを確かめる。
   * 日本とは異なる架空の規則(1日7時間・週35時間・深夜帯なし・UTC)を使う。
   */
  const FICTIONAL: WorkingTimeRules = {
    dailyLimit: 7 * HOUR,
    weeklyLimit: 35 * HOUR,
    flexMultiMonthWeeklyLimit: 35 * HOUR,
    lateNight: { start: 0, end: 0 },
    breaks: [{ over: 5 * HOUR, required: 30 * MINUTE }],
    overtimePremiumThreshold: null,
    flex: { maxSettlementMonths: 1, multiMonthWeeklyAverageLimit: 35 * HOUR },
  };

  const utc = (date: string, hour: number) => toEpochDay(date) * 86400 + hour * HOUR;
  const day = (date: string, from: number, to: number): Punch[] => [
    { kind: "clock_in", at: utc(date, from) },
    { kind: "clock_out", at: utc(date, to) },
  ];
  const noHolidays = (date: string): DayContext => ({
    legalHoliday: false,
    scheduledHoliday: weekday(date) === 6 || weekday(date) === 0,
  });
  it("注入した1日の上限・休憩・タイムゾーンで集計する", () => {
    const r = calculate({
      period: { start: "2026-04-01", end: "2026-04-30" },
      rules: { on: () => FICTIONAL },
      timeZoneOffset: 0,
      weekStart: 1,
      workSystem: { kind: "fixed" },
      punches: day("2026-04-01", 23, 24).concat(day("2026-04-02", 9, 17)),
      dayContext: noHolidays,
    });
    // 4/2: 8時間、休憩なし(5時間超で30分必要 → 警告)。7時間超の1時間が時間外
    const d = r.days.find((x) => x.date === "2026-04-02")!;
    expect(d.overtimeSeconds).toBe(HOUR);
    expect(r.warnings).toContainEqual(expect.objectContaining({ code: "insufficient_break", date: "2026-04-02" }));
    // 深夜帯を持たない規則なので、23時台の勤務も深夜にならない
    expect(r.totals.lateNightSeconds).toBe(0);
    expect(r.totals.overtimeOver60hSeconds).toBe(0);
  });

  it("日付ごとに規則を切り替えられる", () => {
    const rules = {
      on: (date: string): WorkingTimeRules =>
        date < "2026-04-15" ? FICTIONAL : { ...FICTIONAL, dailyLimit: 6 * HOUR },
    };
    const r = calculate({
      period: { start: "2026-04-01", end: "2026-04-30" },
      rules,
      timeZoneOffset: 0,
      weekStart: 1,
      workSystem: { kind: "fixed" },
      punches: day("2026-04-14", 9, 16).concat(day("2026-04-15", 9, 16)),
      dayContext: noHolidays,
    });
    expect(r.days.find((x) => x.date === "2026-04-14")!.overtimeSeconds).toBe(0);
    expect(r.days.find((x) => x.date === "2026-04-15")!.overtimeSeconds).toBe(HOUR);
  });

  it("0時をまたがない深夜帯も扱える", () => {
    const r = calculate({
      period: { start: "2026-04-01", end: "2026-04-30" },
      rules: { on: () => ({ ...FICTIONAL, lateNight: { start: 1 * HOUR, end: 4 * HOUR } }) },
      timeZoneOffset: 0,
      weekStart: 1,
      workSystem: { kind: "fixed" },
      punches: day("2026-04-01", 0, 5),
      dayContext: noHolidays,
    });
    expect(r.totals.lateNightSeconds).toBe(3 * HOUR);
  });
});
