import { requiredBreak } from "@kumibase/attendance-engine";
import { HOUR, MINUTE } from "@kumibase/datetime";
import { describe, expect, it } from "vitest";

import { createJpRules, LAW_AMENDMENTS, lawRulesOn, weeklyLimitFor } from "../src/index.ts";

const LARGE = { sme: false, specialMeasureWorkplace: false };
const SME = { sme: true, specialMeasureWorkplace: false };

describe("法令の版", () => {
  it("改正は施行日の古い順に並んでいる", () => {
    const dates = LAW_AMENDMENTS.map((a) => a.effectiveFrom);
    expect(dates.toSorted()).toEqual(dates);
    expect(new Set(LAW_AMENDMENTS.map((a) => a.id)).size).toBe(LAW_AMENDMENTS.length);
  });

  it("[LL-7.2] 60時間超の割増は大企業 2010-04、中小企業 2023-04 から", () => {
    expect(lawRulesOn("2010-03-31", LARGE).overtimeOver60h.enabled).toBe(false);
    expect(lawRulesOn("2010-04-01", LARGE).overtimeOver60h.enabled).toBe(true);
    expect(lawRulesOn("2023-03-31", SME).overtimeOver60h.enabled).toBe(false);
    expect(lawRulesOn("2023-04-01", SME).overtimeOver60h.enabled).toBe(true);
  });

  it("[LL-10.6] 上限規制は大企業 2019-04、中小企業 2020-04 から", () => {
    expect(lawRulesOn("2019-04-01", LARGE).agreement36.enforced).toBe(true);
    expect(lawRulesOn("2019-04-01", SME).agreement36.enforced).toBe(false);
    expect(lawRulesOn("2020-04-01", SME).agreement36.enforced).toBe(true);
  });

  it("改正で変わらない値は基準のまま", () => {
    const r = lawRulesOn("2026-04-01", SME);
    expect(r.workingHours.dailyLimit).toBe(8 * HOUR);
    expect(r.annualLeave.grantTable.full).toEqual([10, 11, 12, 14, 16, 18, 20]);
    expect(r.annualLeave.mandatoryDays).toBe(5);
    expect(r.flex.maxSettlementMonths).toBe(3);
    expect(r.recordRetention).toEqual({ years: 5, transitionalYears: 3 });
  });

  it("[LL-4.5] 特例措置対象事業場は週44時間", () => {
    const r = lawRulesOn("2026-04-01", SME);
    expect(weeklyLimitFor(r, { sme: true, specialMeasureWorkplace: true })).toBe(44 * HOUR);
    expect(weeklyLimitFor(r, SME)).toBe(40 * HOUR);
  });

  it("[LL-8.1] 休憩は6時間・8時間を「超える」ときに必要", () => {
    const r = createJpRules(LARGE).workingTime.on("2026-04-01");
    expect(requiredBreak(r, 6 * HOUR)).toBe(0);
    expect(requiredBreak(r, 6 * HOUR + 1)).toBe(45 * MINUTE);
    expect(requiredBreak(r, 8 * HOUR)).toBe(45 * MINUTE);
    expect(requiredBreak(r, 8 * HOUR + 1)).toBe(60 * MINUTE);
  });

  it("扱える最古の日付より前は例外", () => {
    expect(() => lawRulesOn("2000-12-31", LARGE)).toThrow(RangeError);
  });
});
