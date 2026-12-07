import { eachDate, HOUR, periodOf, weekday } from "@kumibase/datetime";
import { describe, expect, it } from "vitest";

import type { FlexMonthSummary, Punch, WorkSystem } from "./index.ts";
import { calc, calendar, h, LARGE, work } from "./test-helpers.ts";

describe("フレックスタイム制(清算期間1か月)", () => {
  const flexCalendar = calendar({}, null);
  const weekdaysOf = (start: string, end: string) =>
    eachDate(start, end).filter((d) => weekday(d) !== 0 && weekday(d) !== 6);

  function flex(
    settlement: { months: number; index: number; prior: FlexMonthSummary[] },
    extra: Partial<Extract<WorkSystem, { kind: "flex" }>> = {},
  ): WorkSystem {
    return { kind: "flex", settlement, frameBasis: "statutory", ...extra };
  }
  const april = periodOf(2026, 4, 0);
  const frame = Math.floor((40 * HOUR * 30) / 7);

  it("[LL-6.3] 法定の総枠を超えた実労働が時間外", () => {
    const days = weekdaysOf("2026-04-01", "2026-04-30");
    const r = calc({
      period: april,
      profile: LARGE,
      workSystem: flex({ months: 1, index: 0, prior: [] }),
      punches: days.flatMap((d) => work(d, "09:00", "19:00", [["12:00", "13:00"]])),
      dayContext: flexCalendar,
    });
    expect(r.flex!.legalFrameSeconds).toBe(frame);
    expect(r.totals.overtimeSeconds).toBe(days.length * 9 * HOUR - frame);
    // 日ごとの時間外は無い
    expect(r.days.every((d) => d.overtimeSeconds === 0)).toBe(true);
  });

  it("[LL-6.1] [LL-6.2] [AT-015] 有給休暇は過不足の清算に含めるが、時間外の判定には含めない", () => {
    const days = weekdaysOf("2026-04-01", "2026-04-30");
    const [l1, l2, ...worked] = days;
    const r = calc({
      period: april,
      profile: LARGE,
      workSystem: flex({ months: 1, index: 0, prior: [] }),
      punches: worked.flatMap((d) => work(d, "09:00", "18:00", [["12:00", "13:00"]])),
      paidLeave: [
        { date: l1!, seconds: h(8) },
        { date: l2!, seconds: h(8) },
      ],
      dayContext: flexCalendar,
    });
    const total = days.length * h(8);
    expect(r.totals.overtimeSeconds).toBe(Math.max(0, worked.length * h(8) - frame));
    expect(r.flex!.withinStatutoryExcessSeconds).toBe(total - r.totals.overtimeSeconds - frame);
    expect(r.flex!.shortageSeconds).toBe(0);
  });

  it("[LL-6.2] 所定の総労働時間に足りない分は不足", () => {
    const r = calc({
      period: april,
      profile: LARGE,
      workSystem: flex({ months: 1, index: 0, prior: [] }, { contractSeconds: h(160) }),
      punches: weekdaysOf("2026-04-01", "2026-04-20").flatMap((d) => work(d, "09:00", "18:00", [["12:00", "13:00"]])),
      dayContext: flexCalendar,
    });
    expect(r.flex!.shortageSeconds).toBe(h(160) - r.totals.workedSeconds);
  });

  it("[LL-6.7] 前月の不足の繰越は、法定の総枠を超えない範囲まで", () => {
    const r = calc({
      period: april,
      profile: LARGE,
      workSystem: flex({ months: 1, index: 0, prior: [] }, { contractSeconds: h(168), carriedShortageSeconds: h(10) }),
      punches: [],
      dayContext: flexCalendar,
    });
    expect(r.flex!.contractSeconds).toBe(frame);
  });

  it("[LL-6.4] 完全週休2日制の特例では、所定労働日数 × 8時間を総枠にできる", () => {
    const r = calc({
      period: april,
      profile: LARGE,
      workSystem: flex({ months: 1, index: 0, prior: [] }, { frameBasis: "scheduled_days" }),
      punches: [],
      dayContext: flexCalendar,
    });
    expect(r.flex!.legalFrameSeconds).toBe(weekdaysOf("2026-04-01", "2026-04-30").length * h(8));
  });
});

describe("フレックスタイム制(清算期間3か月)", () => {
  const flexCalendar = calendar({}, null);

  function flex(
    settlement: { months: number; index: number; prior: FlexMonthSummary[] },
    extra: Partial<Extract<WorkSystem, { kind: "flex" }>> = {},
  ): WorkSystem {
    return { kind: "flex", settlement, frameBasis: "statutory", ...extra };
  }
  // 日曜(法定休日)を避けて、指定の日数・1日あたりの時間で働く
  function longDays(start: string, end: string, count: number, hours: number): Punch[] {
    const to = `${String(hours).padStart(2, "0")}:00`;
    return eachDate(start, end)
      .filter((d) => weekday(d) !== 0)
      .slice(0, count)
      .flatMap((d) => work(d, "00:00", to));
  }

  it("[LL-6.6] 各月は週平均50時間超、最終月は清算期間全体の総枠超の残りを時間外とする", () => {
    const months = [
      { period: periodOf(2026, 4, 0), punches: longDays("2026-04-01", "2026-04-30", 10, 23) }, // 230h
      { period: periodOf(2026, 5, 0), punches: longDays("2026-05-01", "2026-05-31", 10, 15) }, // 150h
      { period: periodOf(2026, 6, 0), punches: longDays("2026-06-01", "2026-06-30", 10, 16) }, // 160h
    ];
    const prior: FlexMonthSummary[] = [];
    const overtime: number[] = [];
    for (const [index, mth] of months.entries()) {
      const r = calc({
        period: mth.period,
        profile: LARGE,
        workSystem: flex({ months: 3, index, prior: [...prior] }),
        punches: mth.punches,
        dayContext: flexCalendar,
      });
      overtime.push(r.totals.overtimeSeconds);
      prior.push(r.flex!.summary);
    }
    const april50 = Math.floor((50 * HOUR * 30) / 7);
    expect(overtime[0]).toBe(h(230) - april50);
    expect(overtime[1]).toBe(0);
    const totalFrame = Math.floor((40 * HOUR * 91) / 7);
    expect(overtime[2]).toBe(h(540) - totalFrame - overtime[0]!);
  });

  it("[LL-6.6] 2019年3月以前は清算期間1か月を超えられない", () => {
    expect(() =>
      calc({
        period: periodOf(2019, 3, 0),
        profile: LARGE,
        workSystem: flex({ months: 3, index: 0, prior: [] }),
        punches: [],
        dayContext: flexCalendar,
      }),
    ).toThrow(RangeError);
  });
});

describe("フレックスタイム制の境界", () => {
  /**
   * 境界値と異常系。期待値は docs/domain/labor-law.md の各要件から導いている。
   */
  const APRIL = periodOf(2026, 4, 0);

  const flexOf = (
    settlement: { months: number; index: number; prior: FlexMonthSummary[] },
    extra: Partial<Extract<WorkSystem, { kind: "flex" }>> = {},
  ): WorkSystem => ({
    kind: "flex",
    settlement,
    frameBasis: "statutory",
    ...extra,
  });
  const single = flexOf({ months: 1, index: 0, prior: [] });
  const run = (
    period: { start: string; end: string },
    workSystem: WorkSystem,
    profile = LARGE,
    punches: Punch[] = [],
  ) => calc({ period, profile, workSystem, punches, dayContext: calendar({}, null) });

  it("[LL-6.3] 28・29・30・31日の月の総枠(秒、端数切り捨て)", () => {
    expect(run(periodOf(2026, 2, 0), single).flex!.legalFrameSeconds).toBe(576000);
    expect(run(periodOf(2028, 2, 0), single).flex!.legalFrameSeconds).toBe(596571);
    expect(run(periodOf(2026, 4, 0), single).flex!.legalFrameSeconds).toBe(617142);
    expect(run(periodOf(2026, 5, 0), single).flex!.legalFrameSeconds).toBe(637714);
  });

  it("[LL-6.5] 特例措置対象事業場の週44時間は清算期間1か月のときだけ", () => {
    const special = { sme: true, specialMeasureWorkplace: true };
    expect(run(APRIL, single, special).flex!.legalFrameSeconds).toBe(Math.floor((44 * HOUR * 30) / 7));
    expect(run(APRIL, flexOf({ months: 3, index: 0, prior: [] }), special).flex!.legalFrameSeconds).toBe(
      Math.floor((40 * HOUR * 30) / 7),
    );
  });

  it("[LL-6.6] [LL-6.2] 3か月清算の最終月で、不足と法定内の超過を清算期間全体で確定する", () => {
    const prior: FlexMonthSummary[] = [
      {
        actualSeconds: h(150),
        leaveSeconds: h(8),
        legalFrameSeconds: 617142,
        legalFrameNumerator: 40 * HOUR * 30,
        contractSeconds: h(160),
        overtimeSeconds: 0,
      },
      {
        actualSeconds: h(140),
        leaveSeconds: 0,
        legalFrameSeconds: 637715,
        legalFrameNumerator: 40 * HOUR * 31,
        contractSeconds: h(160),
        overtimeSeconds: 0,
      },
    ];
    const june = periodOf(2026, 6, 0);
    const days = eachDate("2026-06-01", "2026-06-30")
      .filter((d) => weekday(d) !== 0)
      .slice(0, 20);
    const r = run(
      june,
      flexOf({ months: 3, index: 2, prior }, { contractSeconds: h(160) }),
      LARGE,
      days.flatMap((d) => work(d, "09:00", "18:00", [["12:00", "13:00"]])),
    );
    // 実労働 150 + 140 + 160 = 450h、みなし 8h、所定 480h → 不足 22h
    expect(r.flex!.shortageSeconds).toBe(h(22));
    expect(r.flex!.withinStatutoryExcessSeconds).toBe(0);
    expect(r.totals.overtimeSeconds).toBe(0);
  });

  it("[LL-6.6] 清算期間の月数と何か月目かが合わなければ例外", () => {
    expect(() => run(APRIL, flexOf({ months: 3, index: 1, prior: [] }))).toThrow(RangeError);
    expect(() => run(APRIL, flexOf({ months: 4, index: 0, prior: [] }))).toThrow(RangeError);
    expect(() => run(APRIL, flexOf({ months: 0, index: 0, prior: [] }))).toThrow(RangeError);
  });

  it("[LL-6.8] 清算期間1か月で所定が総枠を超えれば警告して頭打ちにする", () => {
    const r = run(APRIL, flexOf({ months: 1, index: 0, prior: [] }, { contractSeconds: h(180) }));
    expect(r.warnings).toContainEqual(expect.objectContaining({ code: "flex_frame_exceeds_legal" }));
    expect(r.flex!.contractSeconds).toBe(617142);
  });

  it("[LL-6.8] 3か月清算の所定は清算期間全体で判定する(月ごとには頭打ちにしない)", () => {
    const months = [periodOf(2026, 4, 0), periodOf(2026, 5, 0), periodOf(2026, 6, 0)];
    const prior: FlexMonthSummary[] = [];
    const warnings: string[] = [];
    for (const [index, period] of months.entries()) {
      const r = run(period, flexOf({ months: 3, index, prior: [...prior] }, { contractSeconds: h(173) }));
      warnings.push(...r.warnings.map((w) => w.code));
      prior.push(r.flex!.summary);
    }
    // 173h × 3 = 519h ≦ 総枠の合計 519.99h
    expect(warnings).not.toContain("flex_frame_exceeds_legal");
    expect(prior[0]!.contractSeconds).toBe(h(173));
  });

  it("[LL-6.7] 不足の繰越は、総枠の範囲内ならそのまま上乗せする", () => {
    const r = run(
      APRIL,
      flexOf({ months: 1, index: 0, prior: [] }, { contractSeconds: h(160), carriedShortageSeconds: h(5) }),
    );
    expect(r.flex!.contractSeconds).toBe(h(165));
  });
  it("[LL-6.8] 清算期間全体の所定が与えられた場合は、月ごとの所定の合計と重複しない", () => {
    const first = run(APRIL, flexOf({ months: 2, index: 0, prior: [] }, { settlementContractSeconds: h(320) }));
    const last = run(
      periodOf(2026, 5, 0),
      flexOf({ months: 2, index: 1, prior: [first.flex!.summary] }, { settlementContractSeconds: h(320) }),
    );
    expect(last.flex!.shortageSeconds).toBe(h(320));
    expect(last.flex!.settlementContractSeconds).toBe(h(320));
    expect(last.warnings.map((w) => w.code)).not.toContain("flex_frame_exceeds_legal");
  });
});

describe("partial settlement on retirement", () => {
  it("keeps prior-month overtime settlement separate when there is no actual work in the final short month", () => {
    const previous = {
      legalFrameNumerator: 40 * HOUR * 30,
      actualSeconds: 200 * HOUR,
      leaveSeconds: 0,
      legalFrameSeconds: Math.floor((40 * HOUR * 30) / 7),
      contractSeconds: 160 * HOUR,
      overtimeSeconds: 0,
    };
    const result = calc({
      period: periodOf(2026, 5, 0),
      profile: LARGE,
      dayContext: calendar({}, null),
      workSystem: {
        kind: "flex",
        settlement: { months: 2, index: 1, prior: [previous] },
        frameBasis: "statutory",
        contractSeconds: Math.floor((160 * HOUR) / 31),
        activeCalendarDays: 1,
        averageCalendarDays: 31,
      },
      punches: [],
    });
    expect(result.totals.overtimeSeconds).toBe(200 * HOUR - Math.floor((40 * HOUR * 31) / 7));
    expect(result.totals.statutorySeconds).toBe(0);
    expect(result.totals.deferredOvertimeSeconds).toBe(result.totals.overtimeSeconds);
  });
});
