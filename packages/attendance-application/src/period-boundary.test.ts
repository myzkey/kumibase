import { expect, it } from "vitest";

import { periodBoundaryWarnings } from "./period-boundary.ts";
const at = (v: string) => Date.parse(v + "+09:00") / 1000;
it("月をまたぐ勤務は両月で未確認とし、原本と計算済みの時間は変更しない", () => {
  const punches = Object.freeze([
    { at: at("2026-03-31T22:00:00"), kind: "clock_in" as const },
    { at: at("2026-04-01T06:00:00"), kind: "clock_out" as const },
  ]);
  expect(periodBoundaryWarnings(punches, { start: "2026-03-01", end: "2026-03-31" }, 32400)).toHaveLength(1);
  expect(periodBoundaryWarnings(punches, { start: "2026-04-01", end: "2026-04-30" }, 32400)).toHaveLength(1);
  expect(punches).toHaveLength(2);
});
it("境界で終了した半開区間と月内の夜勤は対象外にしない", () => {
  expect(
    periodBoundaryWarnings(
      [
        { at: at("2026-03-31T16:00:00"), kind: "clock_in" },
        { at: at("2026-04-01T00:00:00"), kind: "clock_out" },
      ],
      { start: "2026-03-01", end: "2026-03-31" },
      32400,
    ),
  ).toEqual([]);
  expect(
    periodBoundaryWarnings(
      [
        { at: at("2026-04-02T22:00:00"), kind: "clock_in" },
        { at: at("2026-04-03T06:00:00"), kind: "clock_out" },
      ],
      { start: "2026-04-01", end: "2026-04-30" },
      32400,
    ),
  ).toEqual([]);
});
