import { describe, expect, it } from "vitest";

import { evaluateWorkplaceAbsoluteLimits as assess } from "./workplace-overtime-review.ts";
const H = 3600,
  limits = { monthlyBelow: 100 * H, averageMax: 80 * H, minMonths: 2, maxMonths: 6 };
describe("absolute caps across workplace transfers", () => {
  it("does not offset holiday or overtime across workplaces and detects the inclusive 100-hour boundary", () => {
    expect(assess([0, 0, 0, 0, 0, 100 * H], "2026-06-01", limits)).toEqual([
      expect.objectContaining({
        code: "law_monthly_100h",
        detail: { seconds: 100 * H, scope: "all_company_workplaces" },
      }),
    ]);
    expect(assess([0, 0, 0, 0, 0, 100 * H - 1], "2026-06-01", limits)).toEqual([]);
  });
  it("accepts exactly 80 hours and detects a one-second excess without rounding it away", () => {
    expect(assess([0, 0, 0, 0, 80 * H, 80 * H], "2026-06-01", limits)).toEqual([]);
    expect(assess([0, 0, 0, 0, 80 * H, 80 * H + 1], "2026-06-01", limits)).toEqual([
      expect.objectContaining({ code: "law_multi_month_average_80h", detail: expect.objectContaining({ months: 2 }) }),
    ]);
  });
  it("checks longer windows and rejects incomplete or negative input instead of inventing zero months", () => {
    expect(assess([90 * H, 90 * H, 90 * H, 90 * H, 70 * H, 70 * H], "2026-06-01", limits)).toEqual([
      expect.objectContaining({ code: "law_multi_month_average_80h", detail: expect.objectContaining({ months: 5 }) }),
    ]);
    for (const values of [[0], [0, 0, 0, 0, 0, -1], [0, 0, 0, 0, 0, Infinity]])
      expect(() => assess(values, "2026-06-01", limits)).toThrow("invalid_workplace_overtime_figures");
  });
});
