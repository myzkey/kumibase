import type { LocalDate, Seconds } from "@kumibase/datetime";

/**
 * 集計エンジンが必要とする労働時間の規則(ポート)。
 *
 * エンジンは法令を知らない。法域ごとの実装(日本は packages/jp)が、
 * 事業場の属性と日付から具体的な値を解決して渡す。
 */
export type BreakRequirement = {
  /** 労働時間がこの長さを「超える」と */
  over: Seconds;
  /** この長さの休憩が必要 */
  required: Seconds;
};

export type WorkingTimeRules = {
  /** 1日の法定労働時間 */
  dailyLimit: Seconds;
  /** 1週の法定労働時間(事業場の属性を反映済み) */
  weeklyLimit: Seconds;
  /** フレックスタイム制で清算期間が1か月を超えるときの1週の法定労働時間 */
  flexMultiMonthWeeklyLimit: Seconds;
  /** 深夜の時間帯(0時からの秒。start > end なら日をまたぐ) */
  lateNight: { start: Seconds; end: Seconds };
  /** 必要な休憩 */
  breaks: readonly BreakRequirement[];
  /** 時間外のうち別区分で数える長さ(日本では月60時間)。対象外なら null */
  overtimePremiumThreshold: Seconds | null;
  /** DIで指定した未確認の経過措置。開始日をまたぐ期間は参考計算として必ず警告する。 */
  premiumTransitionRequiresReviewFrom?: LocalDate;
  flex: {
    maxSettlementMonths: number;
    /** 清算期間が1か月を超える場合の、各月の週平均の上限 */
    multiMonthWeeklyAverageLimit: Seconds;
  };
};

export interface WorkingTimeRuleProvider {
  /** その日に適用される規則 */
  on(date: LocalDate): WorkingTimeRules;
}

/** 労働時間に対して必要な休憩の長さ。「超える」で判定する */
export function requiredBreak(rules: WorkingTimeRules, workedSeconds: Seconds): Seconds {
  let required = 0;
  for (const r of rules.breaks) if (workedSeconds > r.over) required = Math.max(required, r.required);
  return required;
}
