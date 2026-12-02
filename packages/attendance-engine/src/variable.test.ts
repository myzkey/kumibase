import { eachDate, HOUR, periodOf, weekday } from "@kumibase/datetime";
import { describe, expect, it } from "vitest";

import type { DayContext, Punch } from "./index.ts";
import { calc, h, LARGE, work } from "./test-helpers.ts";

describe("1か月単位の変形労働時間制", () => {
  const april = periodOf(2026, 4, 0);
  const ten = { start: h(9), end: h(20), breakSeconds: h(1) };
  const six = { start: h(9), end: h(16), breakSeconds: h(1) };
  // 月・水は10時間、火・木・金は6時間、土日は休み(週38時間)
  const shifts = (date: string): DayContext => {
    const wd = weekday(date);
    if (wd === 0) return { legalHoliday: true, scheduledHoliday: true };
    if (wd === 6) return { legalHoliday: false, scheduledHoliday: true };
    return { legalHoliday: false, scheduledHoliday: false, schedule: wd === 1 || wd === 3 ? ten : six };
  };
  const run = (punches: Punch[], dayContext = shifts) =>
    calc({ period: april, profile: LARGE, workSystem: { kind: "monthly_variable" }, punches, dayContext });

  it("[LL-5.1] 所定が8時間を超える日は、その所定を超えた分だけが時間外", () => {
    const r = run([
      ...work("2026-04-06", "09:00", "20:00", [["12:00", "13:00"]]),
      ...work("2026-04-08", "09:00", "21:00", [["12:00", "13:00"]]),
    ]);
    expect(r.days.find((d) => d.date === "2026-04-06")!.overtimeSeconds).toBe(0);
    expect(r.days.find((d) => d.date === "2026-04-08")!.overtimeSeconds).toBe(h(1));
  });

  it("[LL-5.1] 所定6時間の日の8時間までは法定内残業", () => {
    const r = run(work("2026-04-07", "09:00", "18:00", [["12:00", "13:00"]]));
    expect(r.days.find((d) => d.date === "2026-04-07")).toMatchObject({
      withinScheduledSeconds: h(6),
      extraWithinStatutorySeconds: h(2),
      overtimeSeconds: 0,
    });
  });

  it("[LL-5.2] 週の所定が40時間以下なら、週40時間を超えた分が時間外", () => {
    // 4/6(月)10h、4/7(火)8h、4/8(水)10h、4/9(木)6h、4/10(金)6h = 40h、4/11(土)2h
    const r = run([
      ...work("2026-04-06", "09:00", "20:00", [["12:00", "13:00"]]),
      ...work("2026-04-07", "09:00", "18:00", [["12:00", "13:00"]]),
      ...work("2026-04-08", "09:00", "20:00", [["12:00", "13:00"]]),
      ...work("2026-04-09", "09:00", "16:00", [["12:00", "13:00"]]),
      ...work("2026-04-10", "09:00", "16:00", [["12:00", "13:00"]]),
      ...work("2026-04-11", "09:00", "11:00"),
    ]);
    expect(r.totals.overtimeSeconds).toBe(h(2));
    expect(r.days.find((d) => d.date === "2026-04-11")!.overtimeSeconds).toBe(h(2));
  });

  it("[LL-5.3] 変形期間の総枠を超えた分は、期間の終わりに時間外とする", () => {
    // 月〜土に7.5時間の所定(週45時間)。期間の総枠 171時間25分42秒 を超える
    const s75 = { start: h(9), end: h(17.5), breakSeconds: h(1) };
    const cal = (date: string): DayContext =>
      weekday(date) === 0
        ? { legalHoliday: true, scheduledHoliday: true }
        : { legalHoliday: false, scheduledHoliday: false, schedule: s75 };
    const days = eachDate("2026-04-01", "2026-04-30").filter((d) => weekday(d) !== 0);
    const r = run(
      days.flatMap((d) => work(d, "09:00", "17:30", [["12:00", "13:00"]])),
      cal,
    );
    const frame = Math.floor((40 * HOUR * 30) / 7);
    expect(r.totals.workedSeconds).toBe(days.length * h(7.5));
    expect(r.totals.overtimeSeconds).toBe(days.length * h(7.5) - frame);
    expect(r.days.at(-1)!.overtimeSeconds).toBeGreaterThan(0);
  });

  it("[LL-5.5] 所定の無い勤務日は警告する", () => {
    const r = run([], (date) => ({
      ...shifts(date),
      ...(date === "2026-04-06" ? { schedule: undefined as never } : {}),
    }));
    expect(r.warnings).toContainEqual(
      expect.objectContaining({ code: "variable_schedule_missing", date: "2026-04-06" }),
    );
  });
});

describe("1か月単位の変形労働時間制の境界", () => {
  /**
   * 境界値と異常系。期待値は docs/domain/labor-law.md の各要件から導いている。
   */
  const APRIL = periodOf(2026, 4, 0);

  const ten = { start: h(9), end: h(20), breakSeconds: h(1) };
  const eight = { start: h(9), end: h(18), breakSeconds: h(1) };
  const shifts = (date: string): DayContext => {
    const wd = weekday(date);
    if (wd === 0) return { legalHoliday: true, scheduledHoliday: true };
    if (wd === 6) return { legalHoliday: false, scheduledHoliday: true };
    return { legalHoliday: false, scheduledHoliday: false, schedule: wd === 3 ? ten : eight };
  };

  it("[LL-5.4] 期間の境で週を切る(前月の日は週の累計に入らない。制約)", () => {
    // 週 3/29〜4/4 のうち、3/30・3/31 に各8時間、4/1(水)10時間・4/2・4/3 に各8時間
    const punches = ["2026-03-30", "2026-03-31", "2026-04-02", "2026-04-03"].flatMap((d) =>
      work(d, "09:00", "18:00", [["12:00", "13:00"]]),
    );
    const r = calc({
      period: APRIL,
      profile: LARGE,
      workSystem: { kind: "monthly_variable" },
      punches: [...punches, ...work("2026-04-01", "09:00", "20:00", [["12:00", "13:00"]])],
      dayContext: shifts,
    });
    expect(r.totals.overtimeSeconds).toBe(0);
    expect(r.totals.workedSeconds).toBe(h(26));
  });

  it("[LL-5.2] 週の所定が40時間を超える週は、その所定がしきい値", () => {
    // 4/6〜4/11 の週に、月〜金 8時間(水は10時間)+ 土 4時間の所定 = 46時間
    const cal = (date: string): DayContext =>
      date === "2026-04-11"
        ? { legalHoliday: false, scheduledHoliday: false, schedule: { start: h(9), end: h(13), breakSeconds: 0 } }
        : shifts(date);
    const punches = [
      ...["06", "07", "09", "10"].flatMap((d) => work(`2026-04-${d}`, "09:00", "18:00", [["12:00", "13:00"]])),
      ...work("2026-04-08", "09:00", "20:00", [["12:00", "13:00"]]),
      ...work("2026-04-11", "09:00", "13:00"),
    ];
    const r = calc({
      period: APRIL,
      profile: LARGE,
      workSystem: { kind: "monthly_variable" },
      punches,
      dayContext: cal,
    });
    expect(r.days.filter((d) => d.date <= "2026-04-11").reduce((s, d) => s + d.overtimeSeconds, 0)).toBe(0);
  });

  it("[LL-5.3] [LL-5.6] 変形期間の総枠は、渡された期間の暦日数で計算する", () => {
    // 15日締めの4月度(3/16〜4/15、31日)。総枠 = 40h × 31 / 7
    const period = periodOf(2026, 4, 15);
    const s75 = { start: h(9), end: h(17.5), breakSeconds: h(1) };
    const cal = (date: string): DayContext =>
      weekday(date) === 0
        ? { legalHoliday: true, scheduledHoliday: true }
        : { legalHoliday: false, scheduledHoliday: false, schedule: s75 };
    const days = eachDate(period.start, period.end).filter((d) => weekday(d) !== 0);
    const r = calc({
      period,
      profile: LARGE,
      workSystem: { kind: "monthly_variable" },
      punches: days.flatMap((d) => work(d, "09:00", "17:30", [["12:00", "13:00"]])),
      dayContext: cal,
    });
    expect(r.totals.overtimeSeconds).toBe(days.length * h(7.5) - Math.floor((40 * HOUR * 31) / 7));
  });
});
