import { describe, expect, it } from "vitest";

import { flexPeriodConditions, flexSegmentOn } from "./flex-period-conditions.ts";
const H = 3600;
const valid = () => ({
  start: "2026-04-01",
  end: "2026-04-30",
  contractSeconds: 140 * H,
  reference: "就業規則第10条・本人合意",
  segments: [
    { start: "2026-04-01", end: "2026-04-14", standardDaySeconds: 8 * H, suspended: false },
    { start: "2026-04-15", end: "2026-04-30", standardDaySeconds: 6 * H, suspended: false },
  ],
});
describe("reviewed flex period conditions", () => {
  it("preserves explicit contract hours and consecutive reduced-hours segments", () => {
    const data = valid(),
      result = flexPeriodConditions(data);
    data.segments[1]!.standardDaySeconds = H;
    expect(flexSegmentOn(result, "2026-04-14")?.standardDaySeconds).toBe(8 * H);
    expect(flexSegmentOn(result, "2026-04-15")?.standardDaySeconds).toBe(6 * H);
    expect(result.contractSeconds).toBe(140 * H);
    expect(Object.isFrozen(result.segments)).toBe(true);
  });
  it.each([
    null,
    {},
    { ...valid(), reference: " " },
    { ...valid(), contractSeconds: -1 },
    { ...valid(), contractSeconds: 160 * H + 1 },
    { ...valid(), segments: [] },
    { ...valid(), segments: [{ ...valid().segments[0], end: "2026-04-13" }, valid().segments[1]] },
    { ...valid(), segments: [valid().segments[0], { ...valid().segments[1], start: "2026-04-14" }] },
    { ...valid(), segments: [{ start: "2026-04-01", end: "2026-04-30", standardDaySeconds: 61, suspended: false }] },
    { ...valid(), segments: [{ start: "2026-04-01", end: "2026-04-30", standardDaySeconds: 6 * H, suspended: true }] },
  ])("rejects invalid, incomplete, overlapping or unjustified conditions %j", (raw) =>
    expect(() => flexPeriodConditions(raw)).toThrow(/invalid_|required/),
  );
  it("allows a zero contract total for full-period suspension and real leap/cross-month periods", () => {
    for (const [start, end] of [
      ["2028-02-01", "2028-02-29"],
      ["2026-04-16", "2026-05-15"],
    ]) {
      const result = flexPeriodConditions({
        start,
        end,
        contractSeconds: 0,
        reference: "休職合意",
        segments: [{ start, end, standardDaySeconds: 6 * H, suspended: true }],
      });
      expect(flexSegmentOn(result, start!)?.suspended).toBe(true);
    }
  });
});
