import { periodOf } from "@kumibase/datetime";
import { describe, expect, it } from "vitest";

import type { Punch } from "./index.ts";
import { calc, calendar, h, LARGE, p, span, work } from "./test-helpers.ts";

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

  it("[LL-2.1] 日をまたぐ勤務は始業日の1勤務として1日8時間を判定する", () => {
    // 4/1 22:00 〜 4/2 08:00(休憩 02:00-03:00)。翌日の始業9時より前に終わる
    const r = run(work("2026-04-01", "22:00", "08:00", [["02:00", "03:00"]]));
    expect(day(r, "2026-04-01")).toMatchObject({ workedSeconds: h(9), overtimeSeconds: h(1) });
    expect(day(r, "2026-04-02").workedSeconds).toBe(0);
    // 深夜は 22:00-05:00 の7時間から休憩1時間を除いた6時間
    expect(day(r, "2026-04-01").lateNightSeconds).toBe(h(6));
  });

  it("[LL-2.2] 翌日の所定始業時刻を過ぎて続いた勤務は、全体を始業日に帰属させて警告する(翌日への切り分けは未対応)", () => {
    const r = run(
      work("2026-04-01", "09:00", "12:00")
        .slice(0, 1)
        .concat(work("2026-04-02", "00:00", "12:00").slice(1)),
    );
    expect(day(r, "2026-04-01").workedSeconds).toBe(h(27));
    expect(day(r, "2026-04-02").workedSeconds).toBe(0);
    expect(r.warnings).toContainEqual(
      expect.objectContaining({ code: "continued_past_next_scheduled_start", date: "2026-04-01" }),
    );
  });

  it("[LL-11.1] 退勤の無い勤務は集計せず警告する", () => {
    const r = run(work("2026-04-01", "09:00", "18:00").slice(0, 1));
    expect(r.totals.workedSeconds).toBe(0);
    expect(r.warnings).toContainEqual(expect.objectContaining({ code: "missing_clock_out", date: "2026-04-01" }));
  });
});

describe("打刻の解釈", () => {
  /**
   * 境界値と異常系。期待値は docs/domain/labor-law.md の各要件から導いている。
   */
  const APRIL = periodOf(2026, 4, 0);
  const fixed = (punches: Punch[], extra: Partial<Parameters<typeof calc>[0]> = {}) =>
    calc({ period: APRIL, profile: LARGE, workSystem: { kind: "fixed" }, punches, dayContext: calendar(), ...extra });
  const day = (r: ReturnType<typeof calc>, date: string) => r.days.find((d) => d.date === date)!;
  const codes = (r: ReturnType<typeof calc>) => r.warnings.map((w) => w.code);

  it("[LL-11.2] 退勤を忘れたまま翌日に出勤しても、前日から続く勤務を作らない", () => {
    const r = fixed([
      p("clock_in", "2026-04-01 09:00"),
      p("clock_in", "2026-04-02 09:00"),
      p("clock_out", "2026-04-02 18:00"),
    ]);
    expect(day(r, "2026-04-01").workedSeconds).toBe(0);
    expect(day(r, "2026-04-02").workedSeconds).toBe(h(9));
    expect(r.warnings).toContainEqual(expect.objectContaining({ code: "missing_clock_out", date: "2026-04-01" }));
  });

  it("[LL-11.3] 同じ時刻の退勤と出勤は、入力の並びに左右されない", () => {
    const a = [
      p("clock_in", "2026-04-01 09:00"),
      p("clock_in", "2026-04-01 13:00"),
      p("clock_out", "2026-04-01 13:00"),
      p("clock_out", "2026-04-01 18:00"),
    ];
    const b = [
      p("clock_in", "2026-04-01 09:00"),
      p("clock_out", "2026-04-01 13:00"),
      p("clock_in", "2026-04-01 13:00"),
      p("clock_out", "2026-04-01 18:00"),
    ];
    expect(day(fixed(a), "2026-04-01").workedSeconds).toBe(h(9));
    expect(day(fixed(b), "2026-04-01").workedSeconds).toBe(h(9));
    expect(day(fixed(a.toReversed()), "2026-04-01").workedSeconds).toBe(h(9));
  });

  it("[LL-11.4] 同じ時刻の出勤と退勤だけの打刻は勤務にならず、それぞれ警告する", () => {
    const r = fixed(span("2026-04-01 09:00", "2026-04-01 09:00"));
    expect(r.totals.workedSeconds).toBe(0);
    expect(codes(r)).toEqual(expect.arrayContaining(["clock_out_without_clock_in", "missing_clock_out"]));
  });

  it("[LL-11.5] 不正な並びの打刻はそれぞれ警告する", () => {
    expect(codes(fixed([p("clock_out", "2026-04-01 18:00")]))).toContain("clock_out_without_clock_in");
    expect(codes(fixed([p("break_start", "2026-04-01 12:00")]))).toContain("break_without_clock_in");
    expect(
      codes(
        fixed([
          p("clock_in", "2026-04-01 09:00"),
          p("break_end", "2026-04-01 13:00"),
          p("clock_out", "2026-04-01 18:00"),
        ]),
      ),
    ).toContain("break_end_without_start");
    expect(
      codes(
        fixed([
          p("clock_in", "2026-04-01 09:00"),
          p("break_start", "2026-04-01 12:00"),
          p("break_start", "2026-04-01 12:10"),
          p("break_end", "2026-04-01 13:00"),
          p("clock_out", "2026-04-01 18:00"),
        ]),
      ),
    ).toContain("duplicate_break_start");
    const r = fixed([
      p("clock_in", "2026-04-01 09:00"),
      p("break_start", "2026-04-01 17:00"),
      p("clock_out", "2026-04-01 18:00"),
    ]);
    expect(codes(r)).toContain("break_not_ended");
    expect(day(r, "2026-04-01").workedSeconds).toBe(h(8));
  });

  it("[LL-11.1] 期間の外の打刻は期間内の集計に影響しない", () => {
    const r = fixed([...work("2026-03-20", "09:00", "18:00"), ...work("2026-05-01", "09:00", "18:00")]);
    expect(r.totals.workedSeconds).toBe(0);
    expect(r.warnings).toEqual([]);
  });

  it("[LL-2.3] 0時以降に出勤した勤務は、その暦日の勤務になる(日の区切りは持たない)", () => {
    const r = fixed(work("2026-04-02", "00:30", "08:00", [["03:00", "03:45"]]));
    expect(day(r, "2026-04-02").workedSeconds).toBe(h(6.75));
    expect(day(r, "2026-04-01").workedSeconds).toBe(0);
  });

  it("[LL-2.1] 翌日の所定始業時刻ちょうどに終わる勤務は警告しない", () => {
    const r = fixed(span("2026-04-01 09:00", "2026-04-02 09:00"));
    expect(day(r, "2026-04-01").workedSeconds).toBe(h(24));
    expect(codes(r)).not.toContain("continued_past_next_scheduled_start");
  });
});
