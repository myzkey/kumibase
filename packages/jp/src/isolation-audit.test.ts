import { describe, expect, it } from "vitest";

import { createJpRules, isNationalHoliday, lawRulesOn } from "./index.ts";
const profile = { sme: true, specialMeasureWorkplace: false };
describe("規則解決の独立性", () => {
  it("1呼出の戻り値の編集が別日・別providerの法定値を破壊しない", () => {
    const first = createJpRules(profile).workingTime.on("2026-04-01");
    const originalNight = first.lateNight.start,
      originalMonths = first.flex.maxSettlementMonths;
    try {
      first.lateNight.start = 0;
      first.flex.maxSettlementMonths = 99;
      expect(createJpRules(profile).workingTime.on("2026-04-02").lateNight.start).toBe(22 * 3600);
      expect(createJpRules(profile).workingTime.on("2026-04-02").flex.maxSettlementMonths).toBe(3);
    } finally {
      first.lateNight.start = originalNight;
      first.flex.maxSettlementMonths = originalMonths;
    }
  });
  it("外部profileの後からの変更が、日付cacheの有無で適用される規則を変えない", () => {
    const mutable = { ...profile },
      provider = createJpRules(mutable);
    expect(provider.workingTime.on("2022-04-01").overtimePremiumThreshold).toBeNull();
    mutable.sme = false;
    mutable.specialMeasureWorkplace = true;
    expect(provider.workingTime.on("2022-04-02").overtimePremiumThreshold).toBeNull();
    expect(provider.workingTime.on("2022-04-01").weeklyLimit).toBe(40 * 3600);
  });
  it("妥当でない暦日を法令施行済と推測しない", () => {
    expect(() => lawRulesOn("2026-02-30", profile)).toThrow(RangeError);
    expect(() => lawRulesOn("2026-99-99", profile)).toThrow(RangeError);
    expect(() => isNationalHoliday("2026-02-30")).toThrow(RangeError);
  });
});

it("公開した改正メタデータから後続計算の施行日を書き換えられない", async () => {
  const { amendmentsInForce } = await import("./index.ts");
  const amendment = amendmentsInForce("2026-04-01", profile).find((row) => row.id === "2023-overtime-premium-sme")!;
  const original = amendment.effectiveFrom;
  try {
    expect(Reflect.set(amendment, "effectiveFrom", "2099-01-01")).toBe(false);
    expect(lawRulesOn("2026-04-01", profile).overtimeOver60h.enabled).toBe(true);
  } finally {
    Reflect.set(amendment, "effectiveFrom", original);
  }
});
it("同一provider・日付のキャッシュと直接解決結果を呼出元の編集から守る", () => {
  const provider = createJpRules(profile),
    first = provider.workingTime.on("2026-04-01");
  first.lateNight.end = 0;
  first.flex.maxSettlementMonths = 99;
  expect(provider.workingTime.on("2026-04-01").lateNight.end).toBe(18000);
  expect(provider.workingTime.on("2026-04-01").flex.maxSettlementMonths).toBe(3);
  const direct = lawRulesOn("2026-04-01", profile);
  direct.workingHours.dailyLimit = 0;
  expect(lawRulesOn("2026-04-01", profile).workingHours.dailyLimit).toBe(28800);
});
