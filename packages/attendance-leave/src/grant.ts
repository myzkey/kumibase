import {
  addDays,
  anniversaryAfterMonths,
  anniversaryAfterYears,
  isValidLocalDate,
  type LocalDate,
  parseLocalDate,
} from "@kumibase/datetime";

import type { AnnualLeaveRuleProvider, LeaveGrantClass } from "./rules.ts";

/**
 * 付与の方式。
 * - hire_date: 雇入れの日から6か月経過時、以降1年ごと(労基法39条1項・2項)
 * - fixed_date: 初回は6か月経過時、2回目以降は毎年の基準日に一斉付与(前倒し)。
 *   前倒しは法定より有利な取扱いなので適法(平6.1.4 基発1号)
 */
export type GrantMethod = { kind: "hire_date" } | { kind: "fixed_date"; monthDay: string };

export type ScheduledGrant = {
  date: LocalDate;
  /** 何回目の付与か(0 = 6か月経過時) */
  index: number;
  days: number;
  /** 時効で消滅する日(この日から使えない) */
  expiresOn: LocalDate;
  /** 出勤率を算定する期間 */
  attendancePeriod: { start: LocalDate; end: LocalDate };
};

function validateMonthDay(monthDay: string): void {
  if (!/^\d{2}-\d{2}$/.test(monthDay) || monthDay === "02-29" || !isValidLocalDate(`2001-${monthDay}`)) {
    throw new RangeError(`invalid base month-day (02-29 is not allowed): ${monthDay}`);
  }
}

/** 付与回数に応じた付与日数。表の最後の値で頭打ち */
export function grantDaysFor(
  rules: AnnualLeaveRuleProvider,
  date: LocalDate,
  grantClass: LeaveGrantClass,
  index: number,
): number {
  if (!Number.isSafeInteger(index) || index < 0) throw new RangeError("invalid leave grant index");
  const entitlement = rules.on(date).grantTable[grantClass];
  if (!entitlement?.length || entitlement.some((days) => !Number.isSafeInteger(days) || days < 0))
    throw new RangeError("invalid annual leave grant table");
  return entitlement.at(Math.min(index, entitlement.length - 1))!;
}

/**
 * 雇入れの日から until までの付与予定を返す。
 * 付与日数は区分(比例付与)と付与回数で決まる。出勤率8割の要件を満たすかは
 * 別途 attendanceRate で確認し、人が判断する(この関数は要件を見ない)。
 */
export function scheduleGrants(params: {
  hireDate: LocalDate;
  method: GrantMethod;
  grantClass: LeaveGrantClass;
  /** 付与日時点の雇用条件を解決する。区分変更を過去へ遡及しない */
  grantClassOn?: (date: LocalDate) => LeaveGrantClass;
  rules: AnnualLeaveRuleProvider;
  until: LocalDate;
}): ScheduledGrant[] {
  const { hireDate, until, method } = params;
  parseLocalDate(hireDate);
  const lastYear = parseLocalDate(until).year;
  if (method.kind === "fixed_date") validateMonthDay(method.monthDay);
  const initialRule = params.rules.on(hireDate);
  if (
    !Number.isSafeInteger(initialRule.firstGrantAfterMonths) ||
    initialRule.firstGrantAfterMonths < 1 ||
    !Number.isSafeInteger(initialRule.grantIntervalMonths) ||
    initialRule.grantIntervalMonths < 1
  )
    throw new RangeError("invalid leave grant interval");
  if (until < hireDate) return [];
  const firstDate = anniversaryAfterMonths(hireDate, initialRule.firstGrantAfterMonths);
  const grants: ScheduledGrant[] = [];
  const emit = (date: LocalDate) => {
    const index = grants.length;
    const effective = params.rules.on(date);
    const start = grants.at(-1)?.date ?? hireDate;
    grants.push({
      date,
      index,
      days: grantDaysFor(params.rules, date, params.grantClassOn?.(date) ?? params.grantClass, index),
      expiresOn: anniversaryAfterYears(date, effective.expiryYears),
      attendancePeriod: { start, end: addDays(date, -1) },
    });
  };
  if (firstDate > until) return grants;
  emit(firstDate);
  if (method.kind === "fixed_date") {
    for (let year = parseLocalDate(firstDate).year; year <= lastYear; year++) {
      const candidate = `${year}-${method.monthDay}`;
      if (candidate > firstDate && candidate <= until) emit(candidate);
    }
  } else {
    // 雇入れ日をアンカーとし、前回の月末補正を次回へ引き継がない。
    for (let index = 1; ; index++) {
      const months = initialRule.firstGrantAfterMonths + index * initialRule.grantIntervalMonths;
      const targetMonth = parseLocalDate(hireDate).year * 12 + parseLocalDate(hireDate).month - 1 + months;
      if (Math.floor(targetMonth / 12) > lastYear) break;
      const candidate = anniversaryAfterMonths(hireDate, months);
      if (candidate > until) break;
      emit(candidate);
    }
  }
  return grants;
}

/**
 * 出勤率の算定(労基法39条1項・10項)。
 * - 分母: 全労働日(所定労働日)から、使用者の責めによる休業日・正当な争議行為の日などを除いたもの
 * - 分子: 出勤した日 + 出勤したものとみなす日(年休、産前産後休業、育児・介護休業、業務上の傷病による休業)
 */
export function attendanceRate(params: {
  /** 要件となる出勤率(AnnualLeaveRules.minimumAttendanceRate) */
  requirement: { numerator: number; denominator: number };
  workdays: readonly LocalDate[];
  attended: ReadonlySet<LocalDate>;
  deemedAttended?: ReadonlySet<LocalDate>;
  excluded?: ReadonlySet<LocalDate>;
}): { workdays: number; attended: number; rate: number | null; meetsRequirement: boolean | null } {
  const { numerator, denominator } = params.requirement;
  if (
    !Number.isSafeInteger(numerator) ||
    !Number.isSafeInteger(denominator) ||
    numerator < 0 ||
    denominator <= 0 ||
    numerator > denominator
  )
    throw new RangeError("invalid attendance rate requirement");
  const counted = new Set<LocalDate>();
  let attended = 0;
  for (const day of params.workdays) {
    parseLocalDate(day);
    if (counted.has(day)) throw new RangeError("duplicate attendance workday");
    counted.add(day);
    if (params.excluded?.has(day)) continue;
    if (params.attended.has(day) || params.deemedAttended?.has(day)) attended++;
  }
  const workdays = [...counted].filter((day) => !params.excluded?.has(day)).length;
  return {
    workdays,
    attended,
    rate: workdays === 0 ? null : attended / workdays,
    meetsRequirement:
      workdays === 0 ? null : BigInt(attended) * BigInt(denominator) >= BigInt(workdays) * BigInt(numerator),
  };
}
