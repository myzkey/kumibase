import { createJpRules } from "@kumibase/jp";
import { expect, it } from "vitest";

import { evaluateAgreement36, type Agreement36, type MonthFigures } from "./agreement36.ts";

const h = 3600;
const rules = createJpRules({ sme: true, specialMeasureWorkplace: false }).overtimeLimits;
const agreement: Agreement36 = {
  id: "primary",
  periodStart: "2026-04-01",
  general: { monthly: 45 * h, annual: 360 * h },
  special: { monthlyWithHoliday: 100 * h - 1, annual: 720 * h, maxMonthsOverGeneral: 6 },
};

it("36条の絶対上限を300年分の連続月で、毎回すべての2〜6月の窓から検証する", () => {
  let seed = 362026;
  const draw = (max: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % max;
  };
  for (let example = 0; example < 300; example++) {
    const months: MonthFigures[] = Array.from({ length: 17 }, (_, index) => ({
      periodStart: new Date(Date.UTC(2025, 10 + index, 1)).toISOString().slice(0, 10),
      periodEnd: new Date(Date.UTC(2025, 11 + index, 0)).toISOString().slice(0, 10),
      overtimeSeconds: draw(95 * h),
      legalHolidaySeconds: draw(30 * h),
      limitsApplicable: true,
    }));
    const findings = evaluateAgreement36({ agreement, months, rules });
    for (let index = 5; index < 17; index++) {
      const month = months[index]!;
      const monthlyViolation = month.overtimeSeconds + month.legalHolidaySeconds >= 100 * h;
      const averageViolation = [2, 3, 4, 5, 6].some((length) => {
        let sum = 0;
        for (let offset = 0; offset < length; offset++)
          sum += months[index - offset]!.overtimeSeconds + months[index - offset]!.legalHolidaySeconds;
        return sum > 80 * h * length;
      });
      expect(
        findings.some((entry) => entry.code === "law_monthly_100h" && entry.periodStart === month.periodStart),
      ).toBe(monthlyViolation);
      expect(
        findings.some(
          (entry) => entry.code === "law_multi_month_average_80h" && entry.periodStart === month.periodStart,
        ),
      ).toBe(averageViolation);
    }
    expect(findings.some((entry) => entry.code === "law_annual_720h")).toBe(
      months.slice(5).reduce((sum, month) => sum + month.overtimeSeconds, 0) > 720 * h,
    );
    expect(findings.some((entry) => entry.code === "history_incomplete")).toBe(false);
  }
});

it("不正な協定値・見込み入力を計算へ渡さない", () => {
  for (const value of [-1, NaN, Infinity, 0.1]) {
    expect(() =>
      evaluateAgreement36({
        agreement: { ...agreement, general: { ...agreement.general, monthly: value } },
        months: [],
        rules,
      }),
    ).toThrow(RangeError);
  }
  for (const warnRatio of [0, -1, 1.1, NaN])
    expect(() => evaluateAgreement36({ agreement, months: [], rules, warnRatio })).toThrow(RangeError);
  expect(() =>
    evaluateAgreement36({ agreement, months: [], rules, inProgress: { elapsedDays: 32, totalDays: 31 } }),
  ).toThrow(RangeError);
});

it("確認可能な法令版より前の適用履歴は判定不能にし、その他の障害は握りつぶさない", () => {
  const months: MonthFigures[] = Array.from({ length: 6 }, (_, index) => ({
    periodStart: new Date(Date.UTC(2001, 4 + index, 1)).toISOString().slice(0, 10),
    periodEnd: new Date(Date.UTC(2001, 5 + index, 0)).toISOString().slice(0, 10),
    overtimeSeconds: 0,
    legalHolidaySeconds: 0,
  }));
  const configuration = { ...agreement, periodStart: "2001-10-01" };
  const law = rules.on("2026-10-01");
  const incomplete = evaluateAgreement36({
    agreement: configuration,
    months,
    rules: {
      on(date) {
        if (date < "2001-04-01") throw new RangeError("before available legislation");
        return law;
      },
    },
  });
  expect(incomplete).toContainEqual(expect.objectContaining({ code: "history_incomplete", periodStart: "2001-10-01" }));
  expect(() =>
    evaluateAgreement36({
      agreement: configuration,
      months,
      rules: {
        on(date) {
          if (date < "2001-04-01") throw new Error("provider unavailable");
          return law;
        },
      },
    }),
  ).toThrow("provider unavailable");
});
