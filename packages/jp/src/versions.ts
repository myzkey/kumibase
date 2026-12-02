import type { LocalDate } from "@kumibase/datetime";

import { freezeLawData } from "./freeze.ts";
import type { LawProfile, LawRules } from "./rules.ts";

type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K];
};

export type LawAmendment = {
  id: string;
  /** 施行日 */
  effectiveFrom: LocalDate;
  /** 適用対象を絞る場合の条件。省略時は全事業場 */
  appliesTo?: (profile: LawProfile) => boolean;
  title: string;
  /** 根拠(条文・法令番号) */
  basis: string[];
  changes: DeepPartial<LawRules>;
};

/**
 * 法改正の一覧。施行日の古い順。
 *
 * 運用ルール:
 * - 既存の項目は書き換えない(過去の計算結果が変わるため)。誤りの訂正は理由を残して行う
 * - 公布済みで未施行の改正は、施行日を入れて先に追加してよい
 * - 適用猶予業種(建設・自動車運転・医師など)の特例は未対応(docs/roadmap.md)
 */
export const LAW_AMENDMENTS: readonly LawAmendment[] = [
  {
    id: "2010-overtime-premium-large",
    effectiveFrom: "2010-04-01",
    appliesTo: (p) => !p.sme,
    title: "月60時間超の時間外労働の割増率引上げ(大企業)",
    basis: ["労働基準法37条1項ただし書", "平成20年法律第89号"],
    changes: { overtimeOver60h: { enabled: true } },
  },
  {
    id: "2010-hourly-leave",
    effectiveFrom: "2010-04-01",
    title: "時間単位年休(年5日以内)",
    basis: ["労働基準法39条4項", "平成20年法律第89号"],
    changes: { annualLeave: { hourlyMaxDaysPerYear: 5 } },
  },
  {
    id: "2019-workstyle-large",
    effectiveFrom: "2019-04-01",
    appliesTo: (p) => !p.sme,
    title: "時間外労働の上限規制(大企業)",
    basis: ["労働基準法36条4項〜6項", "平成30年法律第71号"],
    changes: { agreement36: { enforced: true } },
  },
  {
    id: "2019-flex-and-leave",
    effectiveFrom: "2019-04-01",
    title: "フレックスタイム制の清算期間の上限延長(3か月)、年5日の時季指定義務",
    basis: ["労働基準法32条の3", "労働基準法39条7項", "平成30年法律第71号"],
    changes: { flex: { maxSettlementMonths: 3 }, annualLeave: { mandatoryDays: 5 } },
  },
  {
    id: "2020-workstyle-sme",
    effectiveFrom: "2020-04-01",
    appliesTo: (p) => p.sme,
    title: "時間外労働の上限規制(中小企業)",
    basis: ["労働基準法36条4項〜6項", "平成30年法律第71号附則3条"],
    changes: { agreement36: { enforced: true } },
  },
  {
    id: "2020-record-retention",
    effectiveFrom: "2020-04-01",
    title: "記録の保存期間の延長(5年、経過措置で当分の間3年)",
    basis: ["労働基準法109条", "労働基準法附則143条1項", "令和2年法律第13号"],
    changes: { recordRetention: { years: 5, transitionalYears: 3 } },
  },
  {
    id: "2023-overtime-premium-sme",
    effectiveFrom: "2023-04-01",
    appliesTo: (p) => p.sme,
    title: "月60時間超の時間外労働の割増率引上げ(中小企業への猶予の廃止)",
    basis: ["労働基準法37条1項ただし書", "平成30年法律第71号"],
    changes: { overtimeOver60h: { enabled: true } },
  },
];

freezeLawData(LAW_AMENDMENTS);
