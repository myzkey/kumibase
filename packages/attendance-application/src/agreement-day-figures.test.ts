import type { DayResult } from "@kumibase/attendance-engine";
import { describe, expect, it } from "vitest";

import { agreementDayFigures, type AgreementDayFiguresInput } from "./agreement-day-figures.ts";

const H = 3600,
  JST = 9 * H;
// Independent UTC arithmetic. Expected holiday intervals below are literal local seconds.
const at = (date: string, seconds: number) => Date.parse(`${date}T00:00:00Z`) / 1000 - JST + seconds;
const day = (
  date: string,
  intervals: { start: number; end: number }[] = [],
  holidaySeconds = 0,
  overtimeSeconds = 0,
  workedSeconds = intervals.reduce((sum, row) => sum + row.end - row.start, 0),
): DayResult => ({
  date,
  workIntervals: intervals,
  workedSeconds,
  legalHolidaySeconds: holidaySeconds,
  overtimeSeconds,
  lateNightSeconds: 0,
  recordedBreakSeconds: 0,
  deductedBreakSeconds: 0,
  withinScheduledSeconds: 0,
  extraWithinStatutorySeconds: 0,
});
const empty = (): AgreementDayFiguresInput => ({
  report: {
    period: { start: "2026-04-30", end: "2026-05-01" },
    days: [day("2026-04-30"), day("2026-05-01")],
    totals: { legalHolidaySeconds: 0 },
  },
  timeZoneOffset: JST,
  isLegalHoliday: (date) => date === "2026-05-01",
});
describe("36協定の勤務帰属日と休日実暦日のadapter", () => {
  it("前日夜から翌法定休日へ跨ぐ実労働を暦日分割し、OTだけは勤務帰属日へ保持する", () => {
    const input = empty();
    input.report.days = [
      day("2026-04-30", [{ start: at("2026-04-30", 22 * H), end: at("2026-05-01", 6 * H) }], 6 * H, 2 * H),
      day("2026-05-01"),
    ];
    input.report.totals.legalHolidaySeconds = 6 * H;
    expect(agreementDayFigures(input)).toEqual([
      { date: "2026-04-30", overtimeSeconds: 2 * H, holidayIntervals: [] },
      { date: "2026-05-01", overtimeSeconds: 0, holidayIntervals: [{ start: 0, end: 6 * H }] },
    ]);
  });
  it("前日帰属と当日帰属の複数勤務・実休憩のgapを実休日へ合成する", () => {
    const input = empty();
    input.report.days = [
      day("2026-04-30", [{ start: at("2026-04-30", 22 * H), end: at("2026-05-01", 2 * H) }], 2 * H),
      day(
        "2026-05-01",
        [
          { start: at("2026-05-01", 8 * H), end: at("2026-05-01", 12 * H) },
          { start: at("2026-05-01", 13 * H), end: at("2026-05-01", 17 * H) },
        ],
        8 * H,
      ),
    ];
    input.report.totals.legalHolidaySeconds = 10 * H;
    expect(agreementDayFigures(input)[1]!.holidayIntervals).toEqual([
      { start: 0, end: 2 * H },
      { start: 8 * H, end: 12 * H },
      { start: 13 * H, end: 17 * H },
    ]);
  });
  it("00:00/24:00を半開で扱い、隣接と同一帰属日の重複をunionして二重計上しない", () => {
    const input = empty();
    input.report.days = [
      day("2026-04-30"),
      day(
        "2026-05-01",
        [
          { start: at("2026-05-01", 12 * H), end: at("2026-05-01", 24 * H) },
          { start: at("2026-05-01", 0), end: at("2026-05-01", 12 * H) },
          { start: at("2026-05-01", 6 * H), end: at("2026-05-01", 18 * H) },
          { start: at("2026-05-01", 24 * H), end: at("2026-05-01", 24 * H) },
        ],
        24 * H,
        0,
        24 * H,
      ),
    ];
    input.report.totals.legalHolidaySeconds = 24 * H;
    expect(agreementDayFigures(input)[1]!.holidayIntervals).toEqual([{ start: 0, end: 86400 }]);
  });
  it("休日開始直前の1秒は非休日、開始ちょうどの1秒だけを休日にする", () => {
    const input = empty();
    input.report.days = [
      day("2026-04-30", [{ start: at("2026-04-30", 86400 - 1), end: at("2026-05-01", 1) }], 1),
      day("2026-05-01"),
    ];
    input.report.totals.legalHolidaySeconds = 1;
    expect(agreementDayFigures(input)[1]!.holidayIntervals).toEqual([{ start: 0, end: 1 }]);
  });
  it("固定offsetから暦日を判断し、UTCの日付を休日と誤認しない", () => {
    const input = empty();
    input.timeZoneOffset = 0;
    input.report.days = [
      day("2026-04-30", [{ start: Date.UTC(2026, 3, 30, 23) / 1000, end: Date.UTC(2026, 4, 1, 1) / 1000 }], H),
      day("2026-05-01"),
    ];
    input.report.totals.legalHolidaySeconds = H;
    expect(agreementDayFigures(input)[1]!.holidayIntervals).toEqual([{ start: 0, end: H }]);
  });
  it.each(["before", "after"] as const)("periodの%sへ跨ぐ実区間はclipして正常扱いせず拒否する", (direction) => {
    const input = empty();
    input.report.days = [
      day("2026-04-30", [
        {
          start: direction === "before" ? at("2026-04-29", 23 * H) : at("2026-05-01", 23 * H),
          end: direction === "before" ? at("2026-04-30", H) : at("2026-05-02", H),
        },
      ]),
      day("2026-05-01"),
    ];
    expect(() => agreementDayFigures(input)).toThrow("agreement_interval_outside_period");
  });
  it("別の勤務帰属日間で実時刻が重複すると、OTの帰属を推測せず拒否する", () => {
    const input = empty(),
      interval = { start: at("2026-05-01", H), end: at("2026-05-01", 2 * H) };
    input.report.days = [day("2026-04-30", [interval], H), day("2026-05-01", [interval], H)];
    input.report.totals.legalHolidaySeconds = H;
    expect(() => agreementDayFigures(input)).toThrow("agreement_intervals_overlap_between_workdays");
  });
  it("日付の欠落・重複・期間外を既知0hとして補完しない", () => {
    const input = empty();
    expect(() => agreementDayFigures({ ...input, report: { ...input.report, days: [day("2026-04-30")] } })).toThrow(
      "agreement_report_days_incomplete",
    );
    expect(() =>
      agreementDayFigures({ ...input, report: { ...input.report, days: [day("2026-04-30"), day("2026-04-30")] } }),
    ).toThrow("agreement_report_day_duplicate");
    expect(() =>
      agreementDayFigures({ ...input, report: { ...input.report, days: [day("2026-04-29"), day("2026-05-01")] } }),
    ).toThrow("agreement_report_day_outside_period");
  });
  it.each([NaN, Infinity, -Infinity, 0.5])("不正な区間秒 %s を捨てず拒否する", (value) => {
    const input = empty();
    input.report.days = [day("2026-04-30", [{ start: value, end: at("2026-04-30", H) }], 0, 0, 0), day("2026-05-01")];
    expect(() => agreementDayFigures(input)).toThrow("invalid_agreement_work_interval");
  });
  it("逆転区間・逆転期間・不正offsetを拒否する", () => {
    const input = empty();
    expect(() => agreementDayFigures({ ...input, timeZoneOffset: 0.5 })).toThrow(
      "invalid_agreement_report_period_or_offset",
    );
    expect(() =>
      agreementDayFigures({
        ...input,
        report: { ...input.report, period: { start: "2026-05-01", end: "2026-04-30" } },
      }),
    ).toThrow("invalid_agreement_report_period_or_offset");
    input.report.days = [
      day("2026-04-30", [{ start: at("2026-04-30", H), end: at("2026-04-30", 0) }], 0, 0, 0),
      day("2026-05-01"),
    ];
    expect(() => agreementDayFigures(input)).toThrow("invalid_agreement_work_interval");
  });
  it("日別実働・休日・OTと期間休日総量の不一致を拒否する", () => {
    const input = empty(),
      interval = { start: at("2026-05-01", 0), end: at("2026-05-01", H) };
    input.report.days = [day("2026-04-30"), day("2026-05-01", [interval], H, 0, H + 1)];
    expect(() => agreementDayFigures(input)).toThrow("agreement_day_worked_quantity_mismatch");
    input.report.days = [day("2026-04-30"), day("2026-05-01", [interval], 0)];
    expect(() => agreementDayFigures(input)).toThrow("agreement_day_holiday_or_overtime_quantity_mismatch");
    input.report.days = [day("2026-04-30"), day("2026-05-01", [interval], H, 1)];
    expect(() => agreementDayFigures(input)).toThrow("agreement_day_holiday_or_overtime_quantity_mismatch");
    input.report.days = [day("2026-04-30"), day("2026-05-01", [interval], H)];
    expect(() => agreementDayFigures(input)).toThrow("agreement_holiday_total_mismatch");
  });
  it("不正な暦日・負のOT・非有限の総休日時間を拒否する", () => {
    const input = empty();
    expect(() =>
      agreementDayFigures({
        ...input,
        report: { ...input.report, period: { start: "2026-04-30", end: "2026-04-31" } },
      }),
    ).toThrow(RangeError);
    expect(() =>
      agreementDayFigures({ ...input, report: { ...input.report, totals: { legalHolidaySeconds: NaN } } }),
    ).toThrow("invalid_agreement_day_quantity");
    input.report.days = [day("2026-04-30", [], 0, -1), day("2026-05-01")];
    expect(() => agreementDayFigures(input)).toThrow("invalid_agreement_day_quantity");
  });
  it("休日暦の取得失敗を既知の非休日として補わない", () => {
    const input = empty();
    expect(() =>
      agreementDayFigures({
        ...input,
        isLegalHoliday: () => {
          throw new RangeError("holiday_history_missing");
        },
      }),
    ).toThrow("holiday_history_missing");
  });
  it("勤務帰属日より前の実区間を別日のOTへ付け替えない", () => {
    const input = empty();
    input.report.days = [
      day("2026-04-30"),
      day("2026-05-01", [{ start: at("2026-04-30", 23 * H), end: at("2026-05-01", 0) }]),
    ];
    expect(() => agreementDayFigures(input)).toThrow("agreement_interval_attribution_mismatch");
  });
  it("同じ入力から同じ結果を返し、日や実区間の順序変更・出力編集でも入力を変えない", () => {
    const input = empty();
    input.report.days = [
      day("2026-04-30", [{ start: at("2026-04-30", 9 * H), end: at("2026-04-30", 10 * H) }], 0, H),
      day("2026-05-01"),
    ];
    const before = JSON.stringify(input.report),
      first = agreementDayFigures(input);
    expect(
      agreementDayFigures({ ...input, report: { ...input.report, days: input.report.days.toReversed() } }),
    ).toEqual(first);
    Reflect.set(first[0]!.holidayIntervals, "0", { start: 1, end: 2 });
    expect(JSON.stringify(input.report)).toBe(before);
    expect(agreementDayFigures(input)[0]!.holidayIntervals).toEqual([]);
  });
});
