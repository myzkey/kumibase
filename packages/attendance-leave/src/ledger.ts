import { anniversaryAfterYears, isValidLocalDate, type LocalDate } from "@kumibase/datetime";

import type { AnnualLeaveRuleProvider } from "./rules.ts";

export type Grant = {
  id: string;
  date: LocalDate;
  days: number;
  /** この日から使えない */
  expiresOn: LocalDate;
};

/** 取得の事実。時間単位は日単位へ読み替えず、取得日の換算値で検証する。 */
export type Usage = {
  id: string;
  date: LocalDate;
  unit: "day" | "half" | "hours";
  hours?: number;
  origin?: "request" | "planned" | "designated";
};

export type HoursPerDayChange = { effectiveFrom: LocalDate; hoursPerDay: number };
export type HourlyUnitChange = { effectiveFrom: LocalDate; unitHours: number | null };

export type LedgerParams = {
  grants: readonly Grant[];
  usages: readonly Usage[];
  /** 履歴を指定しない場合の、全期間を通して一定の1日換算時間数 */
  hoursPerDay: number;
  /** 労使協定の取得単位。nullは旧協定等で未確認、1時間と推測しない。 */
  unitHours: number | null;
  unitHoursHistory?: readonly HourlyUnitChange[];
  /** 最初の付与・取得を含む有効日付き履歴。変更前の取得を現在の値で検証し直さない */
  hoursPerDayHistory?: readonly HoursPerDayChange[];
  /** 実績の基準日。後日の取得は別の予約結果とする。時計は参照しない */
  asOf?: LocalDate;
  /** 労使協定の1年の起点。空白や重複期間を推測で補わない */
  yearStarts: readonly LocalDate[];
  rules: AnnualLeaveRuleProvider;
};

export type GrantBalance = {
  grant: Grant;
  days: number;
  hours: number;
};

export type LedgerError =
  | { code: "insufficient_balance"; usageId: string }
  | { code: "hourly_cap_exceeded"; usageId: string }
  | { code: "hourly_not_allowed"; usageId: string }
  | { code: "hourly_year_missing"; usageId: string }
  | { code: "hourly_unit_unconfirmed"; usageId: string }
  | { code: "invalid_hours"; usageId: string };

type Allocation = { usageId: string; grantId: string; days: number; hours: number };
type BalanceSnapshot = { date: LocalDate; balances: GrantBalance[] };
export type LedgerResult = {
  /** asOfまでの実績。asOf省略時は入力済みの全取得を処理した結果 */
  balances: GrantBalance[];
  allocations: Allocation[];
  errors: LedgerError[];
  /** asOf後の予約。実績の取得・拒否とは別に返す */
  reservations: { usageId: string; date: LocalDate; allocations: Allocation[]; errors: LedgerError[] }[];
  projectedBalances: GrantBalance[];
  /** 日付指定の再現用。取得・換算変更ごとの写しで、将来の消費を過去へ混ぜない */
  balanceHistory: BalanceSnapshot[];
  /** 所定変更時の端数時間の調整。元の取得量を上書きしない */
  conversionAdjustments: {
    date: LocalDate;
    grantId: string;
    oldHoursPerDay: number;
    newHoursPerDay: number;
    beforeHours: number;
    afterHours: number;
  }[];
};

const copyBalances = (balances: readonly GrantBalance[]): GrantBalance[] =>
  balances.map((b) => ({ grant: { ...b.grant }, days: b.days, hours: b.hours }));
const validHoursPerDay = (hours: number) => Number.isInteger(hours) && hours >= 1 && hours <= 24;
type Quantity = { days: number; hours: number };
const availableHours = (quantity: Quantity, dayHours: number) => Math.floor(quantity.days) * dayHours + quantity.hours;

/** 時間取得で崩せるのは整数日部分だけ。返却値を確定するまで元の残高は変更しない。 */
function debit(quantity: Quantity, hours: number, dayHours: number): Quantity {
  const borrowedDays = Math.max(0, Math.ceil((hours - quantity.hours) / dayHours));
  return { days: quantity.days - borrowedDays, hours: quantity.hours + borrowedDays * dayHours - hours };
}

/** H21.10.5基発1005第1号 第4。残時間のみ比例変更し、1時間未満は切上げる。 */
function converted(quantity: Quantity, before: number, after: number): Quantity {
  const hours = Math.ceil((quantity.hours * after) / before);
  return { days: quantity.days + Math.floor(hours / after), hours: hours % after };
}

type DebitPlan = { index: number; next: Quantity; allocation: Allocation }[];
function planUsage(balances: readonly GrantBalance[], usage: Usage, hoursPerDay: number): DebitPlan | null {
  let required = usage.unit === "hours" ? usage.hours! : usage.unit === "half" ? 0.5 : 1;
  const plan: DebitPlan = [];
  for (const [index, balance] of balances.entries()) {
    if (balance.grant.date > usage.date || balance.grant.expiresOn <= usage.date) continue;
    const hourly = usage.unit === "hours";
    const taking = Math.min(required, hourly ? availableHours(balance, hoursPerDay) : balance.days);
    if (taking === 0) continue;
    plan.push({
      index,
      next: hourly ? debit(balance, taking, hoursPerDay) : { days: balance.days - taking, hours: balance.hours },
      allocation: {
        usageId: usage.id,
        grantId: balance.grant.id,
        days: hourly ? 0 : taking,
        hours: hourly ? taking : 0,
      },
    });
    required -= taking;
    if (required === 0) return plan;
  }
  return null;
}

function balancesAt(
  history: readonly BalanceSnapshot[],
  initial: readonly GrantBalance[],
  date: LocalDate,
): GrantBalance[] {
  return copyBalances(history.findLast((entry) => entry.date <= date)?.balances ?? initial);
}

export function computeLedger(params: LedgerParams): LedgerResult {
  if (!validHoursPerDay(params.hoursPerDay)) throw new RangeError("hoursPerDay must be an integer from 1 to 24");
  if (params.unitHours !== null && params.unitHours !== undefined && !validHoursPerDay(params.unitHours))
    throw new RangeError("invalid hourly leave unit");
  const units = (params.unitHoursHistory ?? []).toSorted((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  for (const [index, unit] of units.entries()) {
    if (
      !isValidLocalDate(unit.effectiveFrom) ||
      (unit.unitHours !== null && !validHoursPerDay(unit.unitHours)) ||
      (index > 0 && units[index - 1]!.effectiveFrom === unit.effectiveFrom)
    )
      throw new RangeError("invalid hourly leave unit history");
  }
  if (params.asOf !== undefined && !isValidLocalDate(params.asOf)) throw new RangeError("invalid ledger asOf date");
  if (
    new Set(params.grants.map((g) => g.id)).size !== params.grants.length ||
    new Set(params.usages.map((u) => u.id)).size !== params.usages.length
  )
    throw new RangeError("duplicate leave record");
  for (const grant of params.grants) {
    if (
      !isValidLocalDate(grant.date) ||
      !isValidLocalDate(grant.expiresOn) ||
      grant.expiresOn <= grant.date ||
      !Number.isSafeInteger(grant.days * 2) ||
      grant.days < 0
    )
      throw new RangeError("invalid leave grant");
  }
  for (const usage of params.usages)
    if (!isValidLocalDate(usage.date)) throw new RangeError("invalid leave usage date");
  const changes = [...(params.hoursPerDayHistory ?? [])].toSorted((a, b) =>
    a.effectiveFrom.localeCompare(b.effectiveFrom),
  );
  for (const [index, change] of changes.entries()) {
    if (
      !isValidLocalDate(change.effectiveFrom) ||
      !validHoursPerDay(change.hoursPerDay) ||
      (index > 0 && changes[index - 1]!.effectiveFrom === change.effectiveFrom)
    )
      throw new RangeError("invalid hours-per-day history");
  }
  const firstRecord = [...params.grants.map((g) => g.date), ...params.usages.map((u) => u.date)].toSorted()[0];
  if (changes.length > 0 && firstRecord !== undefined && changes[0]!.effectiveFrom > firstRecord) {
    throw new RangeError("hours-per-day history must cover all grants and usages");
  }
  const yearStarts = params.yearStarts.toSorted();
  for (const [index, start] of yearStarts.entries()) {
    if (!isValidLocalDate(start) || (index > 0 && start < anniversaryAfterYears(yearStarts[index - 1]!, 1))) {
      throw new RangeError("hourly leave agreement years must not overlap");
    }
  }
  const initial: GrantBalance[] = params.grants
    .toSorted((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id))
    .map((grant) => ({ grant: { ...grant }, days: grant.days, hours: 0 }));
  const balances = copyBalances(initial);
  const allocations: Allocation[] = [];
  const errors: LedgerError[] = [];
  const balanceHistory: BalanceSnapshot[] = [];
  const conversionAdjustments: LedgerResult["conversionAdjustments"] = [];
  const quotas = new Map<LocalDate, Quantity>();
  const requests = params.usages.toSorted(
    (left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id),
  );
  const byDate = new Map<LocalDate, Usage[]>();
  for (const request of requests) byDate.set(request.date, [...(byDate.get(request.date) ?? []), request]);
  const timeline = new Set([...byDate.keys(), ...changes.map((change) => change.effectiveFrom)]);
  let dayHours = changes[0]?.hoursPerDay ?? params.hoursPerDay;
  for (const date of [...timeline].toSorted()) {
    const newHours = changes.find((change) => change.effectiveFrom === date)?.hoursPerDay;
    if (newHours !== undefined && newHours !== dayHours) {
      for (const balance of balances) {
        if (balance.grant.date > date || balance.grant.expiresOn <= date || balance.hours === 0) continue;
        const next = converted(balance, dayHours, newHours);
        conversionAdjustments.push({
          date,
          grantId: balance.grant.id,
          oldHoursPerDay: dayHours,
          newHoursPerDay: newHours,
          beforeHours: balance.hours,
          afterHours: next.hours,
        });
        Object.assign(balance, next);
      }
      for (const [start, quota] of quotas)
        if (date < anniversaryAfterYears(start, 1)) quotas.set(start, converted(quota, dayHours, newHours));
      dayHours = newHours;
    }
    for (const request of byDate.get(date) ?? []) {
      const reject = (code: LedgerError["code"]) => errors.push({ code, usageId: request.id });
      let quotaChange: { start: LocalDate; next: Quantity } | undefined;
      if (request.unit === "hours") {
        const hours = request.hours;
        if (hours === undefined || !Number.isInteger(hours) || hours < 1 || hours > 24) {
          reject("invalid_hours");
          continue;
        }
        const law = params.rules.on(date);
        if (law.hourlyMaxDaysPerYear === 0) {
          reject("hourly_not_allowed");
          continue;
        }
        const unit =
          params.unitHoursHistory === undefined
            ? params.unitHours
            : units.findLast((entry) => entry.effectiveFrom <= date)?.unitHours;
        if (unit === null || unit === undefined) {
          reject("hourly_unit_unconfirmed");
          continue;
        }
        if (hours % unit !== 0) {
          reject("invalid_hours");
          continue;
        }
        const start = yearStarts.findLast((year) => year <= date && date < anniversaryAfterYears(year, 1));
        if (start === undefined) {
          reject("hourly_year_missing");
          continue;
        }
        const quota = quotas.get(start) ?? { days: law.hourlyMaxDaysPerYear, hours: 0 };
        if (availableHours(quota, dayHours) < hours) {
          reject("hourly_cap_exceeded");
          continue;
        }
        quotaChange = { start, next: debit(quota, hours, dayHours) };
      }
      const plan = planUsage(balances, request, dayHours);
      if (plan === null) {
        reject("insufficient_balance");
        continue;
      }
      // 全付与への充当と年上限を検証した後にだけ、両方の状態を確定する。
      for (const entry of plan) {
        Object.assign(balances[entry.index]!, entry.next);
        allocations.push(entry.allocation);
      }
      if (quotaChange) quotas.set(quotaChange.start, quotaChange.next);
    }
    balanceHistory.push({ date, balances: copyBalances(balances) });
  }
  const requestById = new Map(requests.map((request) => [request.id, request]));
  const actual = (usageId: string) => params.asOf === undefined || requestById.get(usageId)!.date <= params.asOf;
  return {
    balances: params.asOf === undefined ? copyBalances(balances) : balancesAt(balanceHistory, initial, params.asOf),
    allocations: allocations.filter((entry) => actual(entry.usageId)),
    errors: errors.filter((entry) => actual(entry.usageId)),
    reservations: requests
      .filter((request) => !actual(request.id))
      .map((request) => ({
        usageId: request.id,
        date: request.date,
        allocations: allocations.filter((entry) => entry.usageId === request.id),
        errors: errors.filter((entry) => entry.usageId === request.id),
      })),
    projectedBalances: copyBalances(balances),
    balanceHistory,
    conversionAdjustments,
  };
}

/** 指定日までの実績残高。後日の取得・換算変更を遡及して適用しない。 */
export function balanceOn(result: LedgerResult, date: LocalDate): { days: number; hours: number } {
  if (!isValidLocalDate(date)) throw new RangeError("invalid balance date");
  const initial = result.balances.map((b) => ({ grant: b.grant, days: b.grant.days, hours: 0 }));
  return balancesAt(result.balanceHistory, initial, date)
    .filter((b) => b.grant.date <= date && date < b.grant.expiresOn)
    .reduce((sum, b) => ({ days: sum.days + b.days, hours: sum.hours + b.hours }), { days: 0, hours: 0 });
}

/**
 * 年5日の時季指定義務(労基法39条7項・8項)の達成状況。
 * 法定付与日数が10日以上の基準日から1年以内に、取得(請求・計画年休・時季指定)が5日に達しているか。
 * 半日は0.5日として数え、時間単位の取得は数えない(平30.12.28 基発1228第15号)。
 * 繰越分からの取得も数える。
 */
export function mandatoryLeaveStatus(params: {
  grant: Grant;
  /** 法定の付与日数。会社の上乗せ分は含めず、未知の値を実付与から推測しない。 */
  statutoryGrantDays: number;
  usages: readonly Usage[];
  /** 台帳で受け付けられなかった取得(数えない)。computeLedger の結果から rejectedUsageIds で作る */
  rejectedUsageIds?: ReadonlySet<string>;
  /** 取得実績の基準日。未来の予約を年5日の実績へ含めない */
  asOf?: LocalDate;
  rules: AnnualLeaveRuleProvider;
}): { applies: boolean; periodEnd: LocalDate; requiredDays: number; takenDays: number; remainingDays: number } {
  const { grant } = params;
  const rules = params.rules.on(grant.date);
  const periodEnd = anniversaryAfterYears(grant.date, 1);
  const statutoryDays = params.statutoryGrantDays;
  if (!Number.isSafeInteger(statutoryDays) || statutoryDays < 0 || statutoryDays > grant.days)
    throw new RangeError("invalid statutory grant days");
  const applies = rules.mandatoryDays > 0 && statutoryDays >= rules.mandatoryMinGrantDays;
  let takenDays = 0;
  for (const usage of params.usages) {
    if (
      usage.date < grant.date ||
      usage.date >= periodEnd ||
      usage.date > (params.asOf ?? "9999-12-31") ||
      params.rejectedUsageIds?.has(usage.id)
    )
      continue;
    if (usage.unit === "day") takenDays++;
    if (usage.unit === "half") takenDays += 0.5;
  }
  const requiredDays = applies ? rules.mandatoryDays : 0;
  return { applies, periodEnd, requiredDays, takenDays, remainingDays: Math.max(0, requiredDays - takenDays) };
}

/** 所定労働時間(秒)から、時間単位年休の1日分の時間数を求める(1時間未満は切り上げ) */
export function hoursPerDayFromScheduled(scheduledSeconds: number): number {
  return Math.ceil(scheduledSeconds / 3600);
}

/** 台帳で受け付けられなかった取得の ID */
export function rejectedUsageIds(result: LedgerResult): Set<string> {
  return new Set(result.errors.map((e) => e.usageId));
}
