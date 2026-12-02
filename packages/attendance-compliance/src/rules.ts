import type { LocalDate, Seconds } from "@kumibase/datetime";

/**
 * 時間外労働の上限の規則(ポート)。値は法域の実装(packages/jp)から注入する。
 */
export type OvertimeLimitRules = {
  /** 法律上の上限(罰則付き)が適用されるか */
  enforced: boolean;
  /** 限度時間 */
  general: { monthly: Seconds; annual: Seconds };
  /** 対象期間が3か月を超える1年単位の変形労働時間制の限度時間 */
  yearlyVariable: { monthly: Seconds; annual: Seconds };
  /** 特別条項の上限 */
  special: {
    /** 時間外 + 休日労働の月の上限(この値「未満」でなければならない) */
    monthlyWithHolidayBelow: Seconds;
    /** 時間外 + 休日労働の複数月平均の上限(この値「以下」) */
    multiMonthAverageMax: Seconds;
    /** 複数月平均をとる月数の範囲 */
    averageWindowMonths: { min: number; max: number };
    /** 時間外の年の上限(以下) */
    annualMax: Seconds;
    /** 限度時間を超えられる月数の上限(年) */
    monthsOverGeneralPerYear: number;
  };
};

export interface OvertimeLimitRuleProvider {
  on(date: LocalDate): OvertimeLimitRules;
}
