import { periodOf } from "@kumibase/datetime";
import { describe, expect, it } from "vitest";

import type { Punch } from "./index.ts";
import { calc, calendar, h, LARGE, m, span, work } from "./test-helpers.ts";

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

  const day = (r: ReturnType<typeof run>, date: string) => r.days.find((d) => d.date === date)!;

  it("[LL-3.1] [LL-3.2] [AT-009] 法定休日の労働は暦日の0時〜24時で判定し、法定労働時間の判定から外す", () => {
    // 4/4(土) 20:00 〜 4/5(日・法定休日) 02:00
    const r = run(work("2026-04-04", "20:00", "02:00"));
    const sat = day(r, "2026-04-04");
    expect(sat.workedSeconds).toBe(h(6));
    expect(sat.legalHolidaySeconds).toBe(h(2));
    expect(sat.extraWithinStatutorySeconds).toBe(h(4));
    expect(r.totals.legalHolidaySeconds).toBe(h(2));
    expect(r.totals.statutorySeconds).toBe(h(4));
  });

  it("[LL-3.1] 法定休日に始まった勤務が翌日に及んでも、0時以降は休日労働ではない", () => {
    // 4/5(日) 18:00 〜 4/6(月) 01:00
    const r = run(work("2026-04-05", "18:00", "01:00", [["21:00", "21:30"]]));
    const sun = day(r, "2026-04-05");
    expect(sun.legalHolidaySeconds).toBe(h(5.5));
    expect(sun.workedSeconds).toBe(h(6.5));
    expect(sun.lateNightSeconds).toBe(h(3));
  });

  it("[LL-8.1] 休憩が足りないときは既定では警告だけ", () => {
    const r = run(work("2026-04-01", "09:00", "18:00"));
    expect(day(r, "2026-04-01").workedSeconds).toBe(h(9));
    expect(r.warnings).toContainEqual(expect.objectContaining({ code: "insufficient_break" }));
  });

  it("[LL-8.3] [AT-003] [CAL-004] 旧自動控除設定が有効でも実績のない休憩を作らない", () => {
    // 法34条と適正把握ガイドライン: 休憩不足の違反候補を実労働の減算で解消しない。
    for (const [end, seconds] of [
      ["15:30", h(6.5)],
      ["17:00", h(8)],
      ["17:30", h(8.5)],
      ["18:00", h(9)],
    ] as const) {
      const r = run(work("2026-04-01", "09:00", end), { options: { autoDeductBreakShortfall: true } });
      expect(day(r, "2026-04-01")).toMatchObject({ deductedBreakSeconds: 0, workedSeconds: seconds });
      expect(r.warnings).toContainEqual(expect.objectContaining({ code: "insufficient_break" }));
      expect(r.warnings.some((w) => w.code === "auto_break_deducted")).toBe(false);
    }
  });

  it("[LL-8.5] 自動控除は本人の申立てで取り消せる", () => {
    const r = run(work("2026-04-01", "09:00", "18:00"), {
      options: { autoDeductBreakShortfall: true },
      breakDeductionWaivers: ["2026-04-01"],
    });
    expect(day(r, "2026-04-01").deductedBreakSeconds).toBe(0);
    expect(day(r, "2026-04-01").workedSeconds).toBe(h(9));
  });

  it("[LL-8.2] 中抜けの時間は休憩として数える", () => {
    const punches = [...work("2026-04-01", "09:00", "12:00"), ...work("2026-04-01", "13:00", "18:00")];
    const r = run(punches);
    expect(day(r, "2026-04-01")).toMatchObject({ workedSeconds: h(8), recordedBreakSeconds: h(1) });
    expect(r.warnings.filter((w) => w.code === "insufficient_break")).toHaveLength(0);
  });
});

describe("深夜と休日の境界", () => {
  /**
   * 境界値と異常系。期待値は docs/domain/labor-law.md の各要件から導いている。
   */
  const APRIL = periodOf(2026, 4, 0);
  const fixed = (punches: Punch[], extra: Partial<Parameters<typeof calc>[0]> = {}) =>
    calc({ period: APRIL, profile: LARGE, workSystem: { kind: "fixed" }, punches, dayContext: calendar(), ...extra });

  it("[LL-1.1] 深夜帯は22:00を含み5:00を含まない(秒単位)", () => {
    expect(fixed(span("2026-04-01 21:59:59", "2026-04-01 22:00:01")).totals.lateNightSeconds).toBe(1);
    expect(fixed(span("2026-04-02 04:59:59", "2026-04-02 05:00:00")).totals.lateNightSeconds).toBe(1);
    expect(fixed(span("2026-04-02 05:00:00", "2026-04-02 05:00:01")).totals.lateNightSeconds).toBe(0);
  });

  it("[LL-3.1] 法定休日の0:00ちょうどが境界", () => {
    const sat = fixed(span("2026-04-04 16:00", "2026-04-05 00:00"));
    expect(sat.totals.legalHolidaySeconds).toBe(0);
    const sun = fixed(work("2026-04-05", "00:00", "08:30", [["04:00", "04:30"]]));
    expect(sun.totals).toMatchObject({ legalHolidaySeconds: h(8), overtimeSeconds: 0 });
  });

  it("[LL-3.2] 法定休日労働は週40時間の判定に数えない", () => {
    const punches = [
      ...work("2026-04-05", "09:00", "18:00", [["12:00", "13:00"]]),
      ...["06", "07", "08", "09", "10"].flatMap((d) => work(`2026-04-${d}`, "09:00", "18:00", [["12:00", "13:00"]])),
    ];
    expect(fixed(punches).totals).toMatchObject({ overtimeSeconds: 0, legalHolidaySeconds: h(8) });
  });

  it("[LL-3.2] フレックスの実労働にも法定休日労働を数えない", () => {
    const r = calc({
      period: APRIL,
      profile: LARGE,
      workSystem: { kind: "flex", settlement: { months: 1, index: 0, prior: [] }, frameBasis: "statutory" },
      punches: work("2026-04-05", "09:00", "18:00", [["12:00", "13:00"]]),
      dayContext: calendar({}, null),
    });
    expect(r.flex!.actualSeconds).toBe(0);
    expect(r.totals.legalHolidaySeconds).toBe(h(8));
  });
});

describe("休憩の境界", () => {
  /**
   * 境界値と異常系。期待値は docs/domain/labor-law.md の各要件から導いている。
   */
  const APRIL = periodOf(2026, 4, 0);
  const fixed = (punches: Punch[], extra: Partial<Parameters<typeof calc>[0]> = {}) =>
    calc({ period: APRIL, profile: LARGE, workSystem: { kind: "fixed" }, punches, dayContext: calendar(), ...extra });
  const day = (r: ReturnType<typeof calc>, date: string) => r.days.find((d) => d.date === date)!;
  const codes = (r: ReturnType<typeof calc>) => r.warnings.map((w) => w.code);

  it("[LL-8.3] [CAL-004] 6時間を1秒超える実労働を保持して45分の休憩不足を報告する", () => {
    const r = fixed(span("2026-04-01 09:00", "2026-04-01 15:00:01"), { options: { autoDeductBreakShortfall: true } });
    expect(day(r, "2026-04-01")).toMatchObject({ deductedBreakSeconds: 0, workedSeconds: h(6) + 1 });
    expect(r.warnings).toContainEqual(
      expect.objectContaining({
        code: "insufficient_break",
        detail: { requiredSeconds: m(45), recordedSeconds: 0 },
      }),
    );
    const exact = fixed(span("2026-04-01 09:00", "2026-04-01 15:00"), { options: { autoDeductBreakShortfall: true } });
    expect(codes(exact)).not.toContain("insufficient_break");
  });

  it("[LL-8.4] [AT-004] [CAL-004] 推定休憩によって深夜・時間外を減らさない", () => {
    const r = fixed(span("2026-04-01 20:00", "2026-04-02 05:00"), { options: { autoDeductBreakShortfall: true } });
    expect(day(r, "2026-04-01")).toMatchObject({
      deductedBreakSeconds: 0,
      workedSeconds: h(9),
      lateNightSeconds: h(7),
      overtimeSeconds: h(1),
    });
    expect(codes(r)).toContain("insufficient_break");
  });
});
