import { describe, expect, it } from "vitest";

import { CalendarDate, DatePeriod, RuleViolation } from "./index.ts";

describe("業務上の暦日", () => {
  it.each([
    "2026-02-29",
    "2024-02-30",
    "2026-13-01",
    "2026-00-01",
    "2026-1-01",
    "0999-12-31",
    "10000-01-01",
    "2026-01-01T00:00:00Z",
  ])("不正または範囲外の日付 %s を拒否する", (text) => {
    expect(() => CalendarDate.parse(text)).toThrow(RuleViolation);
  });

  it.each([
    ["1000-02-28", "1000-03-01"],
    ["1600-02-28", "1600-02-29"],
    ["1700-02-28", "1700-03-01"],
    ["2000-02-28", "2000-02-29"],
    ["2100-02-28", "2100-03-01"],
    ["2400-02-28", "2400-02-29"],
  ])("グレゴリオ暦の世紀境界 %s", (date, next) => {
    expect(CalendarDate.parse(date).shiftDays(1).iso).toBe(next);
  });

  it("エポックの前後と対応年の両端を保持する", () => {
    expect(CalendarDate.parse("1970-01-01").ordinal).toBe(0);
    expect(CalendarDate.parse("1970-01-01").weekday).toBe(4);
    expect(CalendarDate.fromOrdinal(-1).iso).toBe("1969-12-31");
    for (const text of ["1000-01-01", "9999-12-31"])
      expect(CalendarDate.fromOrdinal(CalendarDate.parse(text).ordinal).iso).toBe(text);
    expect(() => CalendarDate.parse("1000-01-01").shiftDays(-1)).toThrow(RuleViolation);
    expect(() => CalendarDate.parse("9999-12-31").shiftDays(1)).toThrow(RuleViolation);
  });

  it.each([
    ["2023-08-31", 6, "2024-03-01"],
    ["2024-08-31", 6, "2025-03-01"],
    ["2024-02-29", 12, "2025-03-01"],
    ["2026-01-01", 6, "2026-07-01"],
    ["2026-03-31", -1, "2026-03-01"],
  ] as const)("民法143条の応当日 %s + %s月", (text, months, result) => {
    expect(CalendarDate.parse(text).anniversary(months).iso).toBe(result);
  });

  it("15日締め・月末締め・平年2月28日締めの期間を求める", () => {
    const dates = (period: DatePeriod) => [period.start.iso, period.end.iso, period.days];
    expect(dates(DatePeriod.payrollMonth(2026, 4, 15))).toEqual(["2026-03-16", "2026-04-15", 31]);
    expect(dates(DatePeriod.payrollMonth(2026, 2, 0))).toEqual(["2026-02-01", "2026-02-28", 28]);
    expect(dates(DatePeriod.payrollMonth(2026, 3, 28))).toEqual(["2026-03-01", "2026-03-28", 28]);
    expect(dates(DatePeriod.payrollMonth(2024, 3, 28))).toEqual(["2024-02-29", "2024-03-28", 29]);
  });

  it("業務日付を実行環境のタイムゾーンで動かさない", () => {
    const date = CalendarDate.parse("2026-12-02");
    expect(date.midnight(32400)).toBe(Date.parse("2026-12-02T00:00:00+09:00") / 1000);
    expect(date.through(date.shiftDays(2)).map((entry) => entry.iso)).toEqual([
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
    ]);
    expect(() => date.through(date.shiftDays(-1))).toThrow(RuleViolation);
  });
});
