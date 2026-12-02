import { parseLocalDate, type LocalDate } from "@kumibase/datetime";

import { BASE_RULES, type LawProfile, type LawRules } from "./rules.ts";
import { LAW_AMENDMENTS, type LawAmendment } from "./versions.ts";

/** 本システムが計算を受け付ける最古の日付 */
export const EARLIEST_SUPPORTED_DATE: LocalDate = "2001-04-01";

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

// 改正の差分(DeepPartial<LawRules>)を基準の値に重ねる。結果が LawRules の形になることは、
// 型ではなく法令の版のテスト(resolve.test.ts)で確かめている。ジェネリクスの都合でアサーションが避けられない
function deepMerge<T>(base: T, patch: unknown): T {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 上のコメントのとおり
  if (!isPlainObject(base) || !isPlainObject(patch)) return (patch === undefined ? base : patch) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = isPlainObject(v) && isPlainObject(out[k]) ? deepMerge(out[k], v) : v;
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 上のコメントのとおり
  return out as T;
}

/** その日に適用される改正の一覧(施行日順) */
export function amendmentsInForce(date: LocalDate, profile: LawProfile): LawAmendment[] {
  parseLocalDate(date);
  return LAW_AMENDMENTS.filter((a) => a.effectiveFrom <= date && (a.appliesTo?.(profile) ?? true));
}

/**
 * ある日・ある事業場に適用される法令の値を返す。
 * profile が月の途中で変わる(中小企業でなくなる等)場合も、日ごとに呼べば正しく切り替わる。
 */
export function lawRulesOn(date: LocalDate, profile: LawProfile): LawRules {
  parseLocalDate(date);
  if (date < EARLIEST_SUPPORTED_DATE) {
    throw new RangeError(`dates before ${EARLIEST_SUPPORTED_DATE} are not supported: ${date}`);
  }
  // Callers may edit their returned object; never expose BASE_RULES/amendment nested references.
  return structuredClone(
    amendmentsInForce(date, profile).reduce<LawRules>((rules, a) => deepMerge(rules, a.changes), BASE_RULES),
  );
}

/** 事業場の週の法定労働時間(特例措置対象事業場なら44時間) */
export function weeklyLimitFor(rules: LawRules, profile: LawProfile): number {
  return profile.specialMeasureWorkplace
    ? rules.workingHours.weeklyLimitSpecialMeasure
    : rules.workingHours.weeklyLimit;
}
