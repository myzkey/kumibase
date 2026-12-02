import {
  addDays,
  anniversaryAfterMonths,
  anniversaryAfterYears,
  type LocalDate,
  periodDays,
  type Seconds,
} from "@kumibase/datetime";

import type { OvertimeLimitRuleProvider } from "./rules.ts";

/**
 * 事業場で締結・届出した36協定の内容(労基法36条2項)。
 * 対象期間は1年。限度時間は協定で定めた値(法定の上限以下)。
 */
export type Agreement36 = {
  id: string;
  /** 対象期間の起算日 */
  periodStart: LocalDate;
  /** 対象期間が3か月を超える1年単位の変形労働時間制の対象者か(限度時間が42h/320hになる) */
  yearlyVariable?: boolean;
  /** 協定で定めた時間外労働の上限 */
  general: { monthly: Seconds; annual: Seconds };
  /** 特別条項(36条5項)。無ければ限度時間を超えられない */
  special?: {
    /** 時間外 + 休日労働の月の上限 */
    monthlyWithHoliday: Seconds;
    /** 時間外の年の上限 */
    annual: Seconds;
    /** 限度時間を超えられる回数(年) */
    maxMonthsOverGeneral: number;
  };
};

/** 月ごとの実績(月度) */
export type MonthFigures = {
  periodStart: LocalDate;
  periodEnd: LocalDate;
  overtimeSeconds: Seconds;
  legalHolidaySeconds: Seconds;
  /** この月が上限規制の適用対象であるという確認済みの履歴。経過措置期間はfalse */
  limitsApplicable?: boolean;
};

export type FindingCode =
  // 協定の内容そのものが法定の上限を超えている
  | "agreement_general_exceeds_law"
  | "agreement_special_exceeds_law"
  // 実績が協定の上限を超えた
  | "monthly_over_agreement"
  | "annual_over_agreement"
  | "months_over_general_exceeded"
  | "monthly_with_holiday_over_agreement"
  // 実績が法律上の絶対的な上限を超えた(36条6項。協定の有無・内容にかかわらない)
  | "law_monthly_100h"
  | "law_multi_month_average_80h"
  | "law_annual_720h"
  // 予兆
  | "approaching_monthly"
  | "approaching_annual"
  | "projected_monthly_over"
  // 会社の協定に定めた日別・休日・対象者の条件
  | "agreement_employee_not_covered"
  | "daily_over_agreement"
  | "holiday_work_not_permitted"
  | "holiday_days_over_agreement"
  | "holiday_hours_over_agreement"
  | "holiday_time_outside_agreement"
  | "agreement_conditions_missing"
  | "daily_special_clause_required"
  /** 入力が不足し、上限に適合すると判断できない */
  | "history_incomplete";

export type Finding = {
  code: FindingCode;
  severity: "violation" | "warning";
  /** 該当する月度の初日。年単位の指摘では対象期間の起算日 */
  periodStart: LocalDate;
  detail: Record<string, number | string>;
};

export type EvaluateParams = {
  agreement: Agreement36;
  /**
   * 月ごとの実績(古い順)。複数月平均の判定のため、対象期間の前の5か月分も含めてよい。
   * 月度は連続していること。
   */
  months: readonly MonthFigures[];
  rules: OvertimeLimitRuleProvider;
  /**
   * 法律上の上限(複数月平均)の判定に含めてよい最初の日。
   * 上限が適用されない協定(経過措置の対象など)の期間の月は、平均に含めない。
   * 確認済みの初適用日。省略しても協定更新で履歴を切り捨てない。
   * 施行前/経過措置の区別が推測できない場合はhistory_incompleteを返す。
   */
  limitsApplyFrom?: LocalDate;
  /** 予兆を出す割合(既定 0.8) */
  warnRatio?: number;
  /** 進行中の月の見込みを出すための経過日数と暦日数 */
  inProgress?: { elapsedDays: number; totalDays: number };
};

/**
 * 36協定と法律上の上限に照らして、実績を評価する。
 * 入力は時間外と休日労働の時間だけなので、どの労働時間制の人にも同じ判定が働く。
 *
 * 法律上の上限を適用するかは、月の日付ではなく**協定の起算日**で決める。
 * 施行日をまたぐ期間を定めた協定は、その起算日から1年間は上限が適用されない経過措置があるため
 * (平30.9.7 基発0907第1号 第2の14)。
 */
export function evaluateAgreement36(p: EvaluateParams): Finding[] {
  validateEvaluation(p);
  const contract = p.agreement;
  const law = p.rules.on(contract.periodStart);
  const findings: Finding[] = [];
  const record = (
    condition: boolean,
    code: FindingCode,
    periodStart: LocalDate,
    detail: Finding["detail"],
    severity: Finding["severity"] = "violation",
  ) => {
    if (condition) findings.push({ code, severity, periodStart, detail });
  };
  const permitted = contract.yearlyVariable ? law.yearlyVariable : law.general;
  record(
    contract.general.monthly > permitted.monthly || contract.general.annual > permitted.annual,
    "agreement_general_exceeds_law",
    contract.periodStart,
    {
      monthly: contract.general.monthly,
      annual: contract.general.annual,
      legalMonthly: permitted.monthly,
      legalAnnual: permitted.annual,
    },
  );
  const extension = contract.special;
  if (extension)
    record(
      extension.monthlyWithHoliday >= law.special.monthlyWithHolidayBelow ||
        extension.annual > law.special.annualMax ||
        extension.maxMonthsOverGeneral > law.special.monthsOverGeneralPerYear,
      "agreement_special_exceeds_law",
      contract.periodStart,
      { ...extension },
    );
  const endExclusive = anniversaryAfterYears(contract.periodStart, 1);
  const current = p.months.filter(
    (month) => month.periodStart >= contract.periodStart && month.periodStart < endExclusive,
  );
  const annualHours = current.reduce((total, month) => total + month.overtimeSeconds, 0);
  const ratio = p.warnRatio ?? 0.8;
  let aboveMonthly = 0;
  for (const [index, month] of current.entries()) {
    const date = month.periodStart;
    const extra = month.overtimeSeconds;
    const combined = extra + month.legalHolidaySeconds;
    const beyond = extra > contract.general.monthly;
    if (beyond) aboveMonthly++;
    record(beyond && !extension, "monthly_over_agreement", date, {
      overtimeSeconds: extra,
      limit: contract.general.monthly,
    });
    if (extension) {
      record(beyond && aboveMonthly > extension.maxMonthsOverGeneral, "months_over_general_exceeded", date, {
        count: aboveMonthly,
        limit: extension.maxMonthsOverGeneral,
      });
      record(combined > extension.monthlyWithHoliday, "monthly_with_holiday_over_agreement", date, {
        seconds: combined,
        limit: extension.monthlyWithHoliday,
      });
    }
    record(
      !beyond && contract.general.monthly > 0 && extra >= contract.general.monthly * ratio,
      "approaching_monthly",
      date,
      { overtimeSeconds: extra, limit: contract.general.monthly },
      "warning",
    );
    record(law.enforced && combined >= law.special.monthlyWithHolidayBelow, "law_monthly_100h", date, {
      seconds: combined,
    });
    const progress = index === current.length - 1 ? p.inProgress : undefined;
    if (progress && progress.elapsedDays >= 7 && progress.elapsedDays < progress.totalDays) {
      const projected = Math.round((extra * progress.totalDays) / progress.elapsedDays);
      record(
        !beyond && projected > contract.general.monthly,
        "projected_monthly_over",
        date,
        { projectedSeconds: projected, limit: contract.general.monthly },
        "warning",
      );
    }
  }
  if (current.length > 0) {
    const annualLimit = extension?.annual ?? contract.general.annual;
    record(annualHours > annualLimit, "annual_over_agreement", contract.periodStart, {
      overtimeSeconds: annualHours,
      limit: annualLimit,
    });
    record(
      annualHours <= annualLimit && annualLimit > 0 && annualHours >= annualLimit * ratio,
      "approaching_annual",
      contract.periodStart,
      { overtimeSeconds: annualHours, limit: annualLimit },
      "warning",
    );
    record(law.enforced && annualHours > law.special.annualMax, "law_annual_720h", contract.periodStart, {
      overtimeSeconds: annualHours,
    });
  }
  if (!law.enforced) return findings;

  // 連続履歴を一度累積し、2〜6月の差を比較する。平均値の丸めを違反判定に使わない。
  const applicability = (date: LocalDate, explicit?: boolean): boolean | undefined => {
    if (explicit !== undefined) return explicit;
    if (p.limitsApplyFrom !== undefined) return date >= p.limitsApplyFrom;
    if (date >= contract.periodStart) return true;
    if (!p.rules.on(date).enforced) return false;
    try {
      return p.rules.on(anniversaryAfterYears(date, -1)).enforced ? true : undefined;
    } catch (error) {
      if (error instanceof RangeError) return undefined;
      throw error;
    }
  };
  const cumulative = [0];
  const applies = p.months.map((month) => applicability(month.periodStart, month.limitsApplicable));
  for (const month of p.months) cumulative.push(cumulative.at(-1)! + month.overtimeSeconds + month.legalHolidaySeconds);
  const { min, max } = law.special.averageWindowMonths;
  const missingAnnual = current.length > 0 && current[0]!.periodStart !== contract.periodStart;
  for (const [index, month] of p.months.entries()) {
    if (month.periodStart < contract.periodStart || month.periodStart >= endExclusive) continue;
    let incomplete = missingAnnual;
    let reported = false;
    for (let length = min; length <= max; length++) {
      const from = index + 1 - length;
      if (from < 0) {
        const requiredStart = anniversaryAfterMonths(month.periodStart, 1 - length);
        incomplete ||= applicability(requiredStart) !== false;
        continue;
      }
      const window = applies.slice(from, index + 1);
      incomplete ||= window.includes(undefined);
      if (window.some((value) => value !== true)) continue;
      const sum = cumulative[index + 1]! - cumulative[from]!;
      if (!reported && sum > length * law.special.multiMonthAverageMax) {
        record(true, "law_multi_month_average_80h", month.periodStart, {
          months: length,
          averageSeconds: Math.round(sum / length),
        });
        reported = true;
      }
    }
    record(
      incomplete,
      "history_incomplete",
      month.periodStart,
      {
        availablePriorMonths: Math.min(index, max - 1),
        requiredPriorMonths: max - 1,
        reason: missingAnnual
          ? "annual_and_average_history_missing"
          : "average_history_missing_or_applicability_unknown",
      },
      "warning",
    );
  }
  return findings;
}

function validateEvaluation(input: EvaluateParams): void {
  const quantity = (value: number) => Number.isSafeInteger(value) && value >= 0;
  const { agreement } = input;
  const limits = [agreement.general.monthly, agreement.general.annual];
  if (agreement.special)
    limits.push(agreement.special.monthlyWithHoliday, agreement.special.annual, agreement.special.maxMonthsOverGeneral);
  if (!limits.every(quantity)) throw new RangeError("agreement limits require nonnegative integer quantities");
  if (
    input.warnRatio !== undefined &&
    (!Number.isFinite(input.warnRatio) || input.warnRatio <= 0 || input.warnRatio > 1)
  )
    throw new RangeError("invalid agreement warning ratio");
  if (
    input.inProgress &&
    (!quantity(input.inProgress.elapsedDays) ||
      !quantity(input.inProgress.totalDays) ||
      input.inProgress.totalDays === 0 ||
      input.inProgress.elapsedDays > input.inProgress.totalDays)
  )
    throw new RangeError("invalid monthly progress");
  for (const [index, month] of input.months.entries()) {
    const days = periodDays({ start: month.periodStart, end: month.periodEnd });
    if (
      days < 28 ||
      days > 31 ||
      month.periodEnd !== addDays(anniversaryAfterMonths(month.periodStart, 1), -1) ||
      !quantity(month.overtimeSeconds) ||
      !quantity(month.legalHolidaySeconds)
    )
      throw new RangeError("month figures require a complete monthly period and nonnegative integer seconds");
    const previous = input.months[index - 1];
    if (previous && addDays(previous.periodEnd, 1) !== month.periodStart)
      throw new RangeError(`months must be consecutive: ${previous.periodEnd} -> ${month.periodStart}`);
  }
}
