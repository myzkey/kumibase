import { describe, expect, it } from "vitest";

import { fromEpochDay, toEpochDay, anniversaryAfterMonths } from "./index.ts";

describe("グレゴリオ暦の一次仕様による日付演算", () => {
  it("全対応年の各月の両端をECMAScriptのUTC時刻と照合する", () => {
    let cases = 0;
    for (let year = 1000; year <= 9999; year++) {
      for (let month = 1; month <= 12; month++) {
        for (const epoch of [Date.UTC(year, month - 1, 1), Date.UTC(year, month, 0)]) {
          const expected = new Date(epoch).toISOString().slice(0, 10);
          expect(toEpochDay(expected), expected).toBe(epoch / 86400000);
          expect(fromEpochDay(epoch / 86400000), expected).toBe(expected);
          cases++;
        }
      }
    }
    expect(cases).toBe(216000);
  }, 20000);
  it.each([
    ["2023-08-31", 6, "2024-03-01"],
    ["2024-08-31", 6, "2025-03-01"],
    ["2024-02-29", 12, "2025-03-01"],
    ["2026-01-01", 6, "2026-07-01"],
  ] as const)("民法143条の応当日 %s + %s月", (date, months, expected) => {
    expect(anniversaryAfterMonths(date, months)).toBe(expected);
  });
  it("支持範囲の外と非整数を拒否する", () => {
    for (const day of [toEpochDay("1000-01-01") - 1, toEpochDay("9999-12-31") + 1, 0.5, NaN, Infinity])
      expect(() => fromEpochDay(day)).toThrow(RangeError);
  });
});
