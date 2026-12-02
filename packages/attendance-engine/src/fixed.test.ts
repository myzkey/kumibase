import { periodOf } from "@kumibase/datetime";
import { describe, expect, it } from "vitest";

import type { DayContext, Punch } from "./index.ts";
import { calc, calendar, h, LARGE, p, span, STANDARD_SCHEDULE, work } from "./test-helpers.ts";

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
  it("[LL-4.1] 所定どおりの勤務は所定内だけになる", () => {
    const r = run(work("2026-04-01", "09:00", "18:00", [["12:00", "13:00"]]));
    expect(day(r, "2026-04-01")).toMatchObject({
      workedSeconds: h(8),
      withinScheduledSeconds: h(8),
      extraWithinStatutorySeconds: 0,
      overtimeSeconds: 0,
    });
    expect(r.totals.statutorySeconds).toBe(h(8));
  });

  it("[LL-4.1] 1日8時間を超えた分は時間外", () => {
    const r = run(work("2026-04-01", "09:00", "20:00", [["12:00", "13:00"]]));
    expect(day(r, "2026-04-01")).toMatchObject({
      workedSeconds: h(10),
      withinScheduledSeconds: h(8),
      overtimeSeconds: h(2),
    });
  });

  it("[LL-4.4] 所定7時間の人の所定外・8時間以内は法定内残業", () => {
    const seven = { start: h(9), end: h(17), breakSeconds: h(1) };
    const r = run(work("2026-04-01", "09:00", "19:00", [["12:00", "13:00"]]), {
      dayContext: calendar({}, seven),
    });
    expect(day(r, "2026-04-01")).toMatchObject({
      withinScheduledSeconds: h(7),
      extraWithinStatutorySeconds: h(1),
      overtimeSeconds: h(1),
    });
  });

  it("[LL-4.2] [AT-006] 週40時間を超えた分は、超えた日の時間外(日の時間外は二重に数えない)", () => {
    // 4/6(月)〜4/11(土) に毎日9時間(実労働)。日の時間外は各1時間、週の累計は8時間×6=48時間
    const punches = ["06", "07", "08", "09", "10", "11"].flatMap((d) =>
      work(`2026-04-${d}`, "09:00", "19:00", [["12:00", "13:00"]]),
    );
    const r = run(punches);
    expect(day(r, "2026-04-10").overtimeSeconds).toBe(h(1));
    // 土曜: 所定休日。日の超過1時間 + 週の超過8時間
    expect(day(r, "2026-04-11")).toMatchObject({ overtimeSeconds: h(9), extraWithinStatutorySeconds: 0 });
    expect(r.totals.overtimeSeconds).toBe(h(6 + 8));
  });

  it("[LL-4.3] [AT-007] 月をまたぐ週は、前月の日も含めて週40時間を判定する", () => {
    // 週は 3/29(日)〜4/4(土)。3/30・3/31 と 4/1〜4/3 に各8時間、4/4(土)に8時間
    const dates = ["2026-03-30", "2026-03-31", "2026-04-01", "2026-04-02", "2026-04-03", "2026-04-04"];
    const r = run(dates.flatMap((d) => work(d, "09:00", "18:00", [["12:00", "13:00"]])));
    expect(day(r, "2026-04-04").overtimeSeconds).toBe(h(8));
    // 前月の日は結果に含めない
    expect(r.days[0]!.date).toBe("2026-04-01");
    expect(r.totals.workedSeconds).toBe(h(32));
    const previous = run(
      dates.flatMap((d) => work(d, "09:00", "18:00", [["12:00", "13:00"]])),
      { period: periodOf(2026, 3, 0) },
    );
    expect(previous.totals.workedSeconds + r.totals.workedSeconds).toBe(h(48));
    expect(previous.totals.overtimeSeconds + r.totals.overtimeSeconds).toBe(h(8));
  });

  it("[LL-4.5] 特例措置対象事業場は週44時間で判定する", () => {
    const punches = ["06", "07", "08", "09", "10", "11"].flatMap((d) =>
      work(`2026-04-${d}`, "09:00", "17:00", [["12:00", "13:00"]]),
    );
    // 7時間 × 6日 = 42時間
    const normal = run(punches);
    const special = run(punches, { profile: { sme: true, specialMeasureWorkplace: true } });
    expect(normal.totals.overtimeSeconds).toBe(h(2));
    expect(special.totals.overtimeSeconds).toBe(0);
  });

  it("[LL-4.2] 区分の合計は実労働時間と一致する", () => {
    const punches = [
      ...work("2026-04-01", "09:00", "23:30", [["12:00", "13:00"]]),
      ...work("2026-04-04", "10:00", "20:00"),
      ...work("2026-04-05", "10:00", "15:00"),
    ];
    const r = run(punches);
    const t = r.totals;
    expect(t.statutorySeconds + t.overtimeSeconds + t.legalHolidaySeconds).toBe(t.workedSeconds);
    expect(t.withinScheduledSeconds + t.extraWithinStatutorySeconds).toBe(t.statutorySeconds);
  });
});

describe("固定時間制の境界", () => {
  /**
   * 境界値と異常系。期待値は docs/domain/labor-law.md の各要件から導いている。
   */
  const APRIL = periodOf(2026, 4, 0);
  const fixed = (punches: Punch[], extra: Partial<Parameters<typeof calc>[0]> = {}) =>
    calc({ period: APRIL, profile: LARGE, workSystem: { kind: "fixed" }, punches, dayContext: calendar(), ...extra });
  const day = (r: ReturnType<typeof calc>, date: string) => r.days.find((d) => d.date === date)!;

  it("[LL-4.1] [LL-1.1] 1日8時間ちょうどは時間外にならず、1秒超えると1秒が時間外", () => {
    const exact = fixed(work("2026-04-01", "09:00", "17:45", [["12:00", "12:45"]]));
    expect(day(exact, "2026-04-01")).toMatchObject({ workedSeconds: h(8), overtimeSeconds: 0 });
    const over = fixed([
      p("clock_in", "2026-04-01 09:00"),
      p("break_start", "2026-04-01 12:00"),
      p("break_end", "2026-04-01 13:00"),
      p("clock_out", "2026-04-01 18:00:01"),
    ]);
    expect(day(over, "2026-04-01").overtimeSeconds).toBe(1);
  });

  it("[LL-4.2] 週40時間ちょうどは時間外にならず、1秒超えると1秒が時間外", () => {
    const weekdays = ["06", "07", "08", "09", "10"].flatMap((d) =>
      work(`2026-04-${d}`, "09:00", "18:00", [["12:00", "13:00"]]),
    );
    expect(fixed(weekdays).totals.overtimeSeconds).toBe(0);
    const plus = fixed([...weekdays, ...span("2026-04-11 10:00", "2026-04-11 10:00:01")]);
    expect(plus.totals.overtimeSeconds).toBe(1);
  });

  it("[LL-4.2] 週の超過は、法定内残業が無ければ所定内から振り替える", () => {
    // 月〜土のすべてに所定8時間がある暦で、毎日8時間
    const sixDays = calendar({ "2026-04-11": { scheduledHoliday: false, schedule: STANDARD_SCHEDULE } });
    const r = fixed(
      ["06", "07", "08", "09", "10", "11"].flatMap((d) => work(`2026-04-${d}`, "09:00", "18:00", [["12:00", "13:00"]])),
      { dayContext: sixDays },
    );
    expect(day(r, "2026-04-11")).toMatchObject({
      withinScheduledSeconds: 0,
      extraWithinStatutorySeconds: 0,
      overtimeSeconds: h(8),
    });
  });

  it("[LL-4.3] 週の起算曜日を変えると判定する週が変わる", () => {
    // 4/5(日)〜4/10(金)に毎日8時間(4/5 は法定休日にしない暦)
    const noSunday = (date: string): DayContext => ({ ...calendar()(date), legalHoliday: false });
    const punches = ["05", "06", "07", "08", "09", "10"].flatMap((d) =>
      work(`2026-04-${d}`, "09:00", "18:00", [["12:00", "13:00"]]),
    );
    // 日曜起算: 4/5〜4/11 の週に48時間 → 8時間
    expect(fixed(punches, { dayContext: noSunday, weekStart: 0 }).totals.overtimeSeconds).toBe(h(8));
    // 月曜起算: 4/5 は前の週、4/6〜4/10 は40時間 → 0
    expect(fixed(punches, { dayContext: noSunday, weekStart: 1 }).totals.overtimeSeconds).toBe(0);
  });

  it("[LL-4.6] 所定内は時間帯ではなく時間数で判定する(制約)", () => {
    const r = fixed(work("2026-04-01", "20:00", "05:00", [["00:00", "01:00"]]));
    expect(day(r, "2026-04-01")).toMatchObject({ withinScheduledSeconds: h(8), overtimeSeconds: 0 });
  });
});
