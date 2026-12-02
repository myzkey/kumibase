import { describe, expect, it } from "vitest";

import {
  addDays,
  anniversaryAfterMonths,
  eachDate,
  isValidLocalDate,
  localDateOf,
  periodOf,
  startOfLocalDay,
  subtractIntervals,
  toMinutesCeil,
  weekday,
} from "./index.ts";

const JST = 9 * 3600;

describe("datetime", () => {
  it("日付の検証と曜日", () => {
    expect(isValidLocalDate("2024-02-29")).toBe(true);
    expect(isValidLocalDate("2025-02-29")).toBe(false);
    expect(weekday("2026-04-05")).toBe(0);
    expect(addDays("2024-02-28", 2)).toBe("2024-03-01");
    expect(eachDate("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  });

  it("1000年より前の年は扱わない(Date.UTC が 0〜99 年を 1900 年代として解釈するため)", () => {
    expect(isValidLocalDate("0050-01-01")).toBe(false);
    expect(isValidLocalDate("1000-01-01")).toBe(true);
  });

  it("JST の暦日と瞬間の変換", () => {
    const start = startOfLocalDay("2026-04-01", JST);
    expect(new Date(start * 1000).toISOString()).toBe("2026-03-31T15:00:00.000Z");
    expect(localDateOf(start, JST)).toBe("2026-04-01");
    expect(localDateOf(start - 1, JST)).toBe("2026-03-31");
  });

  it("応当日が無い月は翌月1日", () => {
    expect(anniversaryAfterMonths("2026-04-01", 6)).toBe("2026-10-01");
    expect(anniversaryAfterMonths("2025-08-31", 6)).toBe("2026-03-01");
    expect(anniversaryAfterMonths("2024-02-29", 12)).toBe("2025-03-01");
  });

  it("月度", () => {
    expect(periodOf(2026, 2, 0)).toEqual({ start: "2026-02-01", end: "2026-02-28" });
    expect(periodOf(2026, 1, 15)).toEqual({ start: "2025-12-16", end: "2026-01-15" });
    expect(() => periodOf(2026, 1, 31)).toThrow(RangeError);
  });

  it("28日締めの月度は、平年の3月度が 3/1 から始まる", () => {
    expect(periodOf(2026, 3, 28)).toEqual({ start: "2026-03-01", end: "2026-03-28" });
    expect(periodOf(2028, 3, 28)).toEqual({ start: "2028-02-29", end: "2028-03-28" });
  });

  it("[AT-005] 重複する休憩区間は和集合として一度だけ控除し勤務外へ切り詰める", () => {
    expect(
      subtractIntervals(
        [{ start: 0, end: 100 }],
        [
          { start: 10, end: 20 },
          { start: 15, end: 30 },
          { start: 90, end: 200 },
        ],
      ),
    ).toEqual([
      { start: 0, end: 10 },
      { start: 30, end: 90 },
    ]);
  });

  it("[LL-1.2] 分への換算は切り上げ", () => {
    expect(toMinutesCeil(61)).toBe(2);
    expect(toMinutesCeil(120)).toBe(2);
  });
});
