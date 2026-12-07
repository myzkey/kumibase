import type { Instant, Interval, LocalDate, Period, Seconds, Weekday } from "@kumibase/datetime";

import type { WorkingTimeRuleProvider } from "./rules.ts";

export type PunchKind = "clock_in" | "clock_out" | "break_start" | "break_end";

export type Punch = {
  at: Instant;
  kind: PunchKind;
};

/** 所定労働の時間帯。0時からの秒で、end が 86400 を超えれば翌日にまたがる */
export type DaySchedule = {
  start: Seconds;
  end: Seconds;
  /** 所定の休憩時間 */
  breakSeconds: Seconds;
};

/** 日ごとの暦と所定(呼び出し側が、その日に有効な設定から組み立てる) */
export type DayContext = {
  /** 法定休日(労基法35条)。暦日の0時〜24時で判定する */
  legalHoliday: boolean;
  /** 所定休日(法定休日も含む) */
  scheduledHoliday: boolean;
  /** 所定の勤務。固定時間制と変形労働時間制で使う。休日や所定の無い日は省略 */
  schedule?: DaySchedule;
};

export type FlexMonthSummary = {
  /** 正確な法定枠。分母は7。複月清算の履歴では必須（旧保存形式は再計算が必要） */
  legalFrameNumerator?: number;
  /** 実労働時間(法定休日労働を除く) */
  actualSeconds: Seconds;
  /** 有給休暇などで労働したものとみなす時間 */
  leaveSeconds: Seconds;
  /** この月の法定枠への寄与。複月では過去月の秒未満端数を繰り越して配賦する */
  legalFrameSeconds: Seconds;
  /** 所定の総労働時間 */
  contractSeconds: Seconds;
  /** この月に時間外労働として確定させた時間 */
  overtimeSeconds: Seconds;
};

export type FlexSettlement = {
  /** 清算期間の月数(1〜3) */
  months: number;
  /** 清算期間の中で何か月目か(0 始まり) */
  index: number;
  /** 同じ清算期間の、これより前の月の集計(index 個) */
  prior: FlexMonthSummary[];
};

export type WorkSystem =
  | { kind: "fixed" }
  | { kind: "monthly_variable" }
  | {
      kind: "flex";
      settlement: FlexSettlement;
      /**
       * 法定労働時間の総枠の決め方。
       * - statutory: 週の法定労働時間 × 暦日数 ÷ 7
       * - scheduled_days: 所定労働日数 × 8時間(完全週休2日制で労使協定がある場合。労基法32条の3第3項)
       */
      frameBasis: "statutory" | "scheduled_days";
      /** 清算期間の総労働時間(所定)。過不足の判定に使う。省略時は法定の総枠 */
      contractSeconds?: Seconds;
      /** 清算期間全体の所定総労働時間。複数月の場合、月ごとの契約の合計よりこちらを優先する */
      settlementContractSeconds?: Seconds;
      /** 前の清算期間から繰り越した不足時間(清算期間1か月のときだけ) */
      carriedShortageSeconds?: Seconds;
      activeCalendarDays?: number;
      averageCalendarDays?: number;
    };

export type CalculationOptions = {
  /** @deprecated 旧入力との互換用。実績のない休憩は控除せず、不足警告を返す */
  autoDeductBreakShortfall?: boolean;
};

export type PaidLeave = {
  date: LocalDate;
  /** 労働したものとみなす時間(1日なら所定労働時間) */
  seconds: Seconds;
};

export type CalculationInput = {
  /** 集計する期間(月度、または変形期間) */
  period: Period;
  /** 労働時間の規則(法域の実装から注入する) */
  rules: WorkingTimeRuleProvider;
  /** 地域時刻の UTC からのオフセット(秒) */
  timeZoneOffset: Seconds;
  /** 週の起算曜日(就業規則の定め) */
  weekStart: Weekday;
  workSystem: WorkSystem;
  /**
   * 打刻。週の判定と日またぎの勤務のため、期間の7日前から期間の翌日までを含めて渡す。
   * 範囲外の打刻があっても、期間内の集計には影響しない。
   */
  punches: readonly Punch[];
  /** 期間の7日前から翌日までの各日の暦と所定 */
  dayContext: (date: LocalDate) => DayContext;
  options?: CalculationOptions;
  paidLeave?: readonly PaidLeave[];
  contractCredits?: readonly PaidLeave[];
  /** @deprecated 旧入力との互換用。申立ての有無によらず実労働を保持する */
  breakDeductionWaivers?: readonly LocalDate[];
};

export type WarningCode =
  | "missing_clock_out"
  | "duplicate_break_start"
  | "continued_past_next_scheduled_start"
  | "clock_out_without_clock_in"
  | "break_without_clock_in"
  | "break_end_without_start"
  | "break_not_ended"
  | "insufficient_break"
  | "auto_break_deducted"
  | "flex_frame_exceeds_legal"
  | "variable_schedule_missing"
  | "protected_work_prohibited"
  | "protected_prescribed_overtime"
  | "protected_statutory_overtime"
  | "protected_holiday_work"
  | "protected_night_work"
  | "protected_monthly_overtime"
  | "protected_annual_overtime"
  | "work_protection_requires_review"
  | "birth_date_confirmation_required"
  | "missing_work_record"
  | "leave_work_overlap"
  | "absence_work_overlap"
  | "period_boundary_requires_review"
  | "absence_leave_overlap"
  | "overlapping_absence"
  | "overtime_premium_transition_requires_review"
  | "schedule_classification_requires_review";

export type Warning = {
  code: WarningCode;
  date?: LocalDate;
  at?: Instant;
  detail?: Record<string, number | string>;
};

export type DayResult = {
  date: LocalDate;
  /** 実労働時間(法定休日労働を含む) */
  workedSeconds: Seconds;
  /** うち法定休日労働 */
  legalHolidaySeconds: Seconds;
  /** うち深夜労働(法定休日労働の中の深夜も含む) */
  lateNightSeconds: Seconds;
  /** 打刻された休憩と、勤務の間の空き時間 */
  recordedBreakSeconds: Seconds;
  /** 旧出力との互換用。実績のない自動控除を廃止したため常に0 */
  deductedBreakSeconds: Seconds;
  /** 所定労働時間内の労働(固定・変形のみ) */
  withinScheduledSeconds: Seconds;
  /** 所定外だが法定労働時間内の労働(法定内残業) */
  extraWithinStatutorySeconds: Seconds;
  /** 法定時間外労働としてこの日に確定した時間 */
  overtimeSeconds: Seconds;
  /** この日に帰属する実労働の区間 */
  workIntervals: Interval[];
};

export type FlexResult = {
  /** 設定された清算期間全体の所定総労働時間(設定時だけ) */
  settlementContractSeconds?: Seconds;
  legalFrameSeconds: Seconds;
  contractSeconds: Seconds;
  actualSeconds: Seconds;
  leaveSeconds: Seconds;
  /** 清算期間が1か月を超える場合の、この月の週平均50時間の枠 */
  monthlyAverageFrameSeconds: Seconds | null;
  /** 所定総労働時間を超え、法定の総枠以内の時間(割増不要だが賃金は発生) */
  withinStatutoryExcessSeconds: Seconds;
  /** 所定総労働時間に対する不足(清算期間の最終月のみ確定) */
  shortageSeconds: Seconds;
  /** 清算期間の最終月か */
  settlementClosed: boolean;
  /** 次の月の判定に渡すための、この月の集計 */
  summary: FlexMonthSummary;
};

export type PeriodTotals = {
  /** Overtime settled this month beyond this month's actual work, originating in earlier flex months. */
  deferredOvertimeSeconds?: Seconds;
  workedSeconds: Seconds;
  /** 法定内の労働(実労働 − 法定休日労働 − 時間外) */
  statutorySeconds: Seconds;
  withinScheduledSeconds: Seconds;
  extraWithinStatutorySeconds: Seconds;
  /** 法定時間外労働 */
  overtimeSeconds: Seconds;
  /** うち月60時間を超える部分 */
  overtimeOver60hSeconds: Seconds;
  lateNightSeconds: Seconds;
  legalHolidaySeconds: Seconds;
  paidLeaveSeconds: Seconds;
};

export type CalculationResult = {
  period: Period;
  workSystem: WorkSystem["kind"];
  days: DayResult[];
  totals: PeriodTotals;
  flex: FlexResult | null;
  warnings: Warning[];
};
