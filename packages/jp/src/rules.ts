import type { BreakRequirement } from "@kumibase/attendance-engine";
import type { LeaveGrantClass } from "@kumibase/attendance-leave";
import { HOUR, MINUTE, type Seconds } from "@kumibase/datetime";

import { freezeLawData } from "./freeze.ts";

/**
 * 事業場の属性のうち、適用される法令の値を変えるもの。
 */
export type LawProfile = {
  /** 中小事業主(労基法138条ほか。資本金または常時使用する労働者数で判定) */
  sme: boolean;
  /** 特例措置対象事業場(労基則25条の2。常時10人未満の商業・映画演劇・保健衛生・接客娯楽) */
  specialMeasureWorkplace: boolean;
};

export type LawRules = {
  workingHours: {
    /** 1日の法定労働時間(労基法32条2項) */
    dailyLimit: Seconds;
    /** 1週の法定労働時間(労基法32条1項) */
    weeklyLimit: Seconds;
    /** 特例措置対象事業場の1週の法定労働時間(労基則25条の2) */
    weeklyLimitSpecialMeasure: Seconds;
  };
  /** 深夜の時間帯。0時からの秒(労基法37条4項) */
  lateNight: { start: Seconds; end: Seconds };
  /** 休憩(労基法34条) */
  breaks: BreakRequirement[];
  /** 月60時間を超える時間外労働の割増(労基法37条1項ただし書) */
  overtimeOver60h: { enabled: boolean; threshold: Seconds };
  /** 時間外労働の上限(労基法36条) */
  agreement36: {
    /** 罰則付きの上限規制が適用されるか */
    enforced: boolean;
    /** 限度時間(36条4項) */
    general: { monthly: Seconds; annual: Seconds };
    /** 対象期間が3か月を超える1年単位の変形労働時間制の限度時間 */
    yearlyVariable: { monthly: Seconds; annual: Seconds };
    /** 特別条項の上限(36条5項・6項) */
    special: {
      /** 時間外+休日労働の月の上限(この値「未満」でなければならない) */
      monthlyWithHolidayBelow: Seconds;
      /** 時間外+休日労働の2〜6か月平均の上限(この値「以下」) */
      multiMonthAverageMax: Seconds;
      /** 平均をとる月数の範囲 */
      averageWindowMonths: { min: number; max: number };
      /** 時間外の年の上限(以下) */
      annualMax: Seconds;
      /** 限度時間を超えられる月数の上限(年あたり) */
      monthsOverGeneralPerYear: number;
    };
  };
  /** フレックスタイム制(労基法32条の3) */
  flex: {
    maxSettlementMonths: number;
    /** 清算期間が1か月を超える場合の、各月の週平均の上限 */
    multiMonthWeeklyAverageLimit: Seconds;
  };
  /** 年次有給休暇(労基法39条) */
  annualLeave: {
    /** 雇入れから初回付与までの月数(39条1項) */
    firstGrantAfterMonths: number;
    /** 2回目以降の付与の間隔(39条2項) */
    grantIntervalMonths: number;
    /** 付与の要件となる出勤率(39条1項・2項。8割以上) */
    minimumAttendanceRate: { numerator: number; denominator: number };
    /** 継続勤務の年数(0.5, 1.5, …)ごとの付与日数。区分別 */
    grantTable: Record<LeaveGrantClass, readonly number[]>;
    /** 時効(労基法115条) */
    expiryYears: number;
    /** 時間単位年休の上限日数(39条4項)。0 なら制度なし */
    hourlyMaxDaysPerYear: number;
    /** 使用者の時季指定義務の日数(39条7項)。0 なら義務なし */
    mandatoryDays: number;
    /** 時季指定義務の対象となる付与日数の下限 */
    mandatoryMinGrantDays: number;
  };
  /** 記録の保存期間(労基法109条・附則143条) */
  recordRetention: { years: number; transitionalYears: number | null };
};

/** 厚労省FAQの表1・表2。行は勤続6か月、以後1年ごと、列は週1/2/3/4日・通常付与。 */
const DAYS_BY_SERVICE = [
  [1, 3, 5, 7, 10],
  [2, 4, 6, 8, 11],
  [2, 4, 6, 9, 12],
  [2, 5, 8, 10, 14],
  [3, 6, 9, 12, 16],
  [3, 6, 10, 13, 18],
  [3, 7, 11, 15, 20],
] as const;

// 保存済みの区分キーは互換境界に限定する。30時間等の適用条件は資格判定で扱う。
const grantColumns = [
  ["days1", 0],
  ["days2", 1],
  ["days3", 2],
  ["days4", 3],
  ["full", 4],
] as const;
const grantTable: Record<LeaveGrantClass, readonly number[]> = { full: [], days4: [], days3: [], days2: [], days1: [] };
for (const [key, column] of grantColumns) {
  grantTable[key] = DAYS_BY_SERVICE.map((row) => row[column]);
}

/** 本システムが扱う最古の基準。これより前の日付の計算は扱わない */
export const BASE_RULES: LawRules = {
  workingHours: { dailyLimit: 8 * HOUR, weeklyLimit: 40 * HOUR, weeklyLimitSpecialMeasure: 44 * HOUR },
  lateNight: { start: 22 * HOUR, end: 5 * HOUR },
  breaks: [
    { over: 6 * HOUR, required: 45 * MINUTE },
    { over: 8 * HOUR, required: 60 * MINUTE },
  ],
  overtimeOver60h: { enabled: false, threshold: 60 * HOUR },
  agreement36: {
    enforced: false,
    general: { monthly: 45 * HOUR, annual: 360 * HOUR },
    yearlyVariable: { monthly: 42 * HOUR, annual: 320 * HOUR },
    special: {
      monthlyWithHolidayBelow: 100 * HOUR,
      multiMonthAverageMax: 80 * HOUR,
      averageWindowMonths: { min: 2, max: 6 },
      annualMax: 720 * HOUR,
      monthsOverGeneralPerYear: 6,
    },
  },
  flex: { maxSettlementMonths: 1, multiMonthWeeklyAverageLimit: 50 * HOUR },
  annualLeave: {
    firstGrantAfterMonths: 6,
    grantIntervalMonths: 12,
    minimumAttendanceRate: { numerator: 8, denominator: 10 },
    grantTable,
    expiryYears: 2,
    hourlyMaxDaysPerYear: 0,
    mandatoryDays: 0,
    mandatoryMinGrantDays: 10,
  },
  recordRetention: { years: 3, transitionalYears: null },
};

freezeLawData(BASE_RULES);
