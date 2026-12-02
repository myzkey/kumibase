import { addDays, anniversaryAfterMonths } from "@kumibase/datetime";
import { createJpRules } from "@kumibase/jp";
import { describe, expect, it } from "vitest";

import { evaluateAgreement36, type Agreement36, type MonthFigures } from "./agreement36.ts";

const HOUR = 3600;
const rules = createJpRules({ sme: true, specialMeasureWorkplace: false }).overtimeLimits;
const agreement: Agreement36 = {
  id: "independent",
  periodStart: "2026-04-01",
  general: { monthly: 45 * HOUR, annual: 360 * HOUR },
  special: { monthlyWithHoliday: 100 * HOUR - 1, annual: 720 * HOUR, maxMonthsOverGeneral: 6 },
};
const sixMonths = (): MonthFigures[] =>
  Array.from({ length: 6 }, (_, index) => {
    const start = anniversaryAfterMonths("2025-11-01", index);
    return {
      periodStart: start,
      periodEnd: addDays(anniversaryAfterMonths(start, 1), -1),
      overtimeSeconds: 0,
      legalHolidaySeconds: 0,
    };
  });
describe("独立算術による36協定の境界監査", () => {
  it("28日あるだけの4月途中の実績を完全な1月として受け入れない", () => {
    const months = sixMonths();
    months[5]!.periodEnd = "2026-04-28";
    expect(() => evaluateAgreement36({ agreement, months, rules })).toThrow(/complete monthly period/);
  });
  for (const span of [2, 3, 4, 5, 6])
    it(`${span}か月平均は休日を含み80h丁度を許容し、総和1秒超をその窓で検知する`, () => {
      const months = sixMonths();
      for (const month of months.slice(6 - span)) {
        month.overtimeSeconds = 40 * HOUR;
        month.legalHolidaySeconds = 40 * HOUR;
      }
      const exact = evaluateAgreement36({ agreement, months, rules });
      expect(exact.filter((f) => f.code === "law_multi_month_average_80h")).toEqual([]);
      expect(exact.filter((f) => f.code === "history_incomplete")).toEqual([]);
      months[6 - span]!.legalHolidaySeconds++;
      expect(
        evaluateAgreement36({ agreement, months, rules }).find((f) => f.code === "law_multi_month_average_80h"),
      ).toMatchObject({ periodStart: "2026-04-01", detail: { months: span } });
    });
  it("月100hは休日合算で未満、年720hは時間外だけで以下を独立に区別する", () => {
    const months = sixMonths();
    months[5]!.overtimeSeconds = 45 * HOUR;
    months[5]!.legalHolidaySeconds = 55 * HOUR - 1;
    expect(evaluateAgreement36({ agreement, months, rules }).some((f) => f.code === "law_monthly_100h")).toBe(false);
    months[5]!.legalHolidaySeconds++;
    expect(evaluateAgreement36({ agreement, months, rules }).some((f) => f.code === "law_monthly_100h")).toBe(true);
    const year = Array.from({ length: 12 }, (_, index) => {
      const start = anniversaryAfterMonths(agreement.periodStart, index);
      return {
        periodStart: start,
        periodEnd: addDays(anniversaryAfterMonths(start, 1), -1),
        overtimeSeconds: 60 * HOUR,
        legalHolidaySeconds: 10 * HOUR,
      };
    });
    expect(evaluateAgreement36({ agreement, months: year, rules }).some((f) => f.code === "law_annual_720h")).toBe(
      false,
    );
    year[11]!.overtimeSeconds++;
    expect(evaluateAgreement36({ agreement, months: year, rules }).some((f) => f.code === "law_annual_720h")).toBe(
      true,
    );
  });
});
