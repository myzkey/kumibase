import { describe, expect, it } from "vitest";

import { addDays, anniversaryAfterMonths, fromEpochDay, localDateOf, periodOf } from "./index.ts";
describe("暦演算の不正入力と対応範囲", () => {
  it.each([NaN, Infinity, -Infinity, 0.5])("日数 %s を有効な暦日へ丸めない", (value) => {
    expect(() => fromEpochDay(value)).toThrow(RangeError);
    expect(() => addDays("2026-04-01", value)).toThrow(RangeError);
    expect(() => anniversaryAfterMonths("2026-04-01", value)).toThrow(RangeError);
  });
  it("対応年の上下限を超えた不正なLocalDateを生成しない", () => {
    expect(() => addDays("9999-12-31", 1)).toThrow(RangeError);
    expect(() => addDays("1000-01-01", -1)).toThrow(RangeError);
    expect(() => periodOf(999, 12, 0)).toThrow(RangeError);
    expect(() => periodOf(2026, 13, 0)).toThrow(RangeError);
  });
  it.each([NaN, Infinity, -Infinity, 0.5])("不正なエポック秒 %s を暦日に変換しない", (value) => {
    expect(() => localDateOf(value, 32400)).toThrow(RangeError);
  });
});

it.each([NaN, Infinity, -Infinity, 0.5])("不正な休憩端点 %s で有効な勤務を消去しない", async (value) => {
  const { subtractIntervals, intervalLength, overlap } = await import("./index.ts");
  expect(() => subtractIntervals([{ start: 0, end: 3600 }], [{ start: value, end: 1800 }])).toThrow(RangeError);
  expect(() => intervalLength({ start: 0, end: value })).toThrow(RangeError);
  expect(() => overlap({ start: 0, end: 3600 }, { start: value, end: 1800 })).toThrow(RangeError);
});
