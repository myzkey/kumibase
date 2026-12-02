import type { OvertimeLimitRuleProvider, OvertimeLimitRules } from "@kumibase/attendance-compliance";
import type { WorkingTimeRuleProvider, WorkingTimeRules } from "@kumibase/attendance-engine";
import type { AnnualLeaveRuleProvider, AnnualLeaveRules } from "@kumibase/attendance-leave";
import type { LocalDate } from "@kumibase/datetime";

import { lawRulesOn, weeklyLimitFor } from "./resolve.ts";
import type { LawProfile, LawRules } from "./rules.ts";

/** 日本の法令を、各業務モジュールの規則のポートとして提供する */
export type JpRules = {
  workingTime: WorkingTimeRuleProvider;
  annualLeave: AnnualLeaveRuleProvider;
  overtimeLimits: OvertimeLimitRuleProvider;
};

/**
 * 事業場の属性(中小事業主か、特例措置対象事業場か)を固定して、規則のプロバイダを作る。
 * 解決結果は日付ごとにキャッシュする。
 */
export function createJpRules(profile: LawProfile): JpRules {
  // A provider represents the profile at construction, including for uncached dates.
  const fixedProfile = Object.freeze({ ...profile });
  const cache = new Map<LocalDate, LawRules>();
  const on = (date: LocalDate): LawRules => {
    let r = cache.get(date);
    if (!r) {
      r = lawRulesOn(date, fixedProfile);
      cache.set(date, r);
    }
    return r;
  };
  return {
    workingTime: {
      on(date): WorkingTimeRules {
        const r = on(date);
        return {
          dailyLimit: r.workingHours.dailyLimit,
          weeklyLimit: weeklyLimitFor(r, fixedProfile),
          // 特例措置対象事業場の週44時間は、清算期間が1か月を超えるフレックスでは使えない(労基則25条の2第3項第2号)
          flexMultiMonthWeeklyLimit: r.workingHours.weeklyLimit,
          lateNight: { ...r.lateNight },
          breaks: r.breaks.map((rule) => ({ ...rule })),
          overtimePremiumThreshold: r.overtimeOver60h.enabled ? r.overtimeOver60h.threshold : null,
          // 2023施行跨月の累計開始を直接説明する一次資料は未確認。
          // 通常の対象日解決とは分離し、自動確定を止める情報をDIする。
          ...(fixedProfile.sme ? { premiumTransitionRequiresReviewFrom: "2023-04-01" } : {}),
          flex: { ...r.flex },
        };
      },
    },
    annualLeave: {
      on(date): AnnualLeaveRules {
        const a = on(date).annualLeave;
        return {
          firstGrantAfterMonths: a.firstGrantAfterMonths,
          grantIntervalMonths: a.grantIntervalMonths,
          minimumAttendanceRate: { ...a.minimumAttendanceRate },
          grantTable: structuredClone(a.grantTable),
          expiryYears: a.expiryYears,
          hourlyMaxDaysPerYear: a.hourlyMaxDaysPerYear,
          mandatoryDays: a.mandatoryDays,
          mandatoryMinGrantDays: a.mandatoryMinGrantDays,
        };
      },
    },
    overtimeLimits: {
      on(date): OvertimeLimitRules {
        return structuredClone(on(date).agreement36);
      },
    },
  };
}
