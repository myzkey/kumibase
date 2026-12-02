import type { LocalDate } from "@kumibase/datetime";

/**
 * 年次有給休暇の規則(ポート)。値は法域の実装(packages/jp)から注入する。
 */

/** 付与の区分。full は通常、daysN は所定労働日数が週N日の比例付与 */
export type LeaveGrantClass = "full" | "days4" | "days3" | "days2" | "days1";

export type AnnualLeaveRules = {
  /** 雇入れから初回付与までの月数 */
  firstGrantAfterMonths: number;
  /** 2回目以降の付与の間隔(月) */
  grantIntervalMonths: number;
  /** 付与の要件となる出勤率(分子/分母。以上で満たす) */
  minimumAttendanceRate: { numerator: number; denominator: number };
  /** 付与回数(0 = 初回)ごとの付与日数。区分別 */
  grantTable: Record<LeaveGrantClass, readonly number[]>;
  /** 時効(年) */
  expiryYears: number;
  /** 時間単位の取得の上限日数(年)。0 なら制度なし */
  hourlyMaxDaysPerYear: number;
  /** 使用者による取得の確保義務の日数。0 なら義務なし */
  mandatoryDays: number;
  /** 取得の確保義務の対象となる付与日数の下限 */
  mandatoryMinGrantDays: number;
};

export interface AnnualLeaveRuleProvider {
  on(date: LocalDate): AnnualLeaveRules;
}
