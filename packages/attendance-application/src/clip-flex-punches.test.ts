import { buildWorkSpans, type Punch } from "@kumibase/attendance-engine";
import { describe, expect, it } from "vitest";

import { clipFlexPunches } from "./clip-flex-punches.ts";
const at = (s: string) => Date.parse(s + "+09:00") / 1000;
describe("workplace ownership across midnight", () => {
  it("preserves all work and breaks exactly once across a transfer", () => {
    const punches: Punch[] = [
      { kind: "clock_in", at: at("2026-04-14T22:00:00") },
      { kind: "break_start", at: at("2026-04-14T23:30:00") },
      { kind: "break_end", at: at("2026-04-15T00:30:00") },
      { kind: "clock_out", at: at("2026-04-15T04:00:00") },
    ];
    const first = clipFlexPunches(punches, { start: "2026-04-01", end: "2026-04-14" }, 32400),
      second = clipFlexPunches(punches, { start: "2026-04-15", end: "9999-12-31" }, 32400);
    const actual = (p: Punch[]) =>
      buildWorkSpans(p).spans.reduce(
        (sum, s) => sum + s.end - s.start - s.breaks.reduce((n, b) => n + b.end - b.start, 0),
        0,
      );
    expect(actual(first.punches)).toBe(1.5 * 3600);
    expect(actual(second.punches)).toBe(3.5 * 3600);
    expect(actual(first.punches) + actual(second.punches)).toBe(actual(punches));
  });
  it("keeps source sequence defects visible on every affected slice", () => {
    const punches: Punch[] = [
      { kind: "clock_in", at: at("2026-04-14T22:00:00") },
      { kind: "break_start", at: at("2026-04-14T23:00:00") },
      { kind: "break_start", at: at("2026-04-15T01:00:00") },
      { kind: "clock_out", at: at("2026-04-15T04:00:00") },
    ];
    for (const period of [
      { start: "2026-04-01", end: "2026-04-14" },
      { start: "2026-04-15", end: "9999-12-31" },
    ])
      expect(clipFlexPunches(punches, period, 32400).warnings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: "duplicate_break_start" }),
          expect.objectContaining({ code: "break_not_ended" }),
        ]),
      );
  });
});
