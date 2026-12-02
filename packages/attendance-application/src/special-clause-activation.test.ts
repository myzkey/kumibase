import type { Agreement36, Finding, MonthFigures } from "@kumibase/attendance-compliance";
import { describe, expect, it } from "vitest";

import {
  assessSpecialClauseActivation,
  type AssessSpecialClauseInput,
  type SpecialClauseActivation,
} from "./special-clause-activation.ts";

const HOUR = 3600;
const employeeId = "11111111-1111-4111-8111-111111111111";
const at = (date: string, time = "12:00:00") => Date.parse(`${date}T${time}+09:00`) / 1000;
const agreement: Agreement36 = {
  id: "a",
  periodStart: "2026-01-01",
  general: { monthly: 45 * HOUR, annual: 360 * HOUR },
  special: { monthlyWithHoliday: 99 * HOUR, annual: 600 * HOUR, maxMonthsOverGeneral: 6 },
};
const row = (month: number, hours: number): MonthFigures => ({
  periodStart: `2026-${String(month).padStart(2, "0")}-01`,
  periodEnd: new Date(Date.UTC(2026, month, 0)).toISOString().slice(0, 10),
  overtimeSeconds: hours * HOUR,
  legalHolidaySeconds: 0,
});
const activation = (): SpecialClauseActivation => ({
  employeeId,
  periodStart: "2026-04-01",
  reference: "協定2026-特別条項発動票04",
  temporaryReason: "突発的な設備故障への一時的な対応",
  procedureAt: at("2026-04-19"),
  procedureContent: "協定第3項所定の代表者への事前協議・承諾記録",
  procedureParties: "事業主と労働者過半数代表者",
  healthMeasureReference: "健康福祉措置実施票2026-04",
});
const base = (): AssessSpecialClauseInput => ({
  employeeId,
  period: { start: "2026-04-01", end: "2026-04-30" },
  agreement,
  figures: [row(1, 10), row(2, 10), row(3, 10), row(4, 46)],
  findings: [],
  now: at("2026-05-01"),
  timeZoneOffset: 9 * HOUR,
  activation: activation(),
  firstMonthlyExcessAt: at("2026-04-20", "18:00:00"),
});

describe("特別条項の手続証跡と数値上限の分離", () => {
  it("日別値だけの超過でも会社の特別日別値の手続を確認し、月・年の超過には数えない", () => {
    const input = {
      ...base(),
      figures: [row(1, 10), row(2, 10), row(3, 10), row(4, 10)],
      dailyExceeded: true,
      firstDailyExcessPeriod: { start: "2026-04-20", end: "2026-04-21" },
    };
    expect(assessSpecialClauseActivation(input)).toMatchObject({
      required: true,
      dailyExceeded: true,
      monthlyExceeded: false,
      annualExceeded: false,
      status: "documented",
      issues: [],
    });
    const { activation: _unused, ...missing } = input;
    expect(assessSpecialClauseActivation(missing)).toMatchObject({
      status: "incomplete",
      issues: ["activation_missing"],
    });
  });

  it.each(["2026-04-20", "2026-04-21"])("超過瞬間不明の夜勤範囲内%sの手続を事前とも事後とも推定しない", (date) => {
    const { firstMonthlyExcessAt: _unused, ...input } = base();
    const result = assessSpecialClauseActivation({
      ...input,
      firstMonthlyExcessPeriod: { start: "2026-04-20", end: "2026-04-21" },
      activation: { ...activation(), procedureAt: at(date) },
    });
    expect(result).toMatchObject({ status: "incomplete", issues: ["chronology_unconfirmed"] });
  });

  it("超過日の範囲より前の手続だけを事前確認し、後なら事後手続にする", () => {
    const { firstMonthlyExcessAt: _unused, ...input } = base();
    const bounded = { ...input, firstMonthlyExcessPeriod: { start: "2026-04-20", end: "2026-04-21" } };
    expect(assessSpecialClauseActivation(bounded).status).toBe("documented");
    expect(
      assessSpecialClauseActivation({ ...bounded, activation: { ...activation(), procedureAt: at("2026-04-22") } }),
    ).toMatchObject({ status: "incomplete", issues: ["procedure_after_excess"] });
    expect(
      assessSpecialClauseActivation({
        ...bounded,
        firstMonthlyExcessPeriod: { start: "2026-03-31", end: "2026-04-01" },
        violationRecordReason: "期間外も確認済という入力",
      }),
    ).toMatchObject({ status: "incomplete", issues: ["excess_time_outside_period"] });
  });
  it("4月末までない28日間の概算を完全な36協定月としてdocumentedにしない", () => {
    const input = base();
    input.period.end = "2026-04-28";
    input.figures = input.figures.map((r) =>
      r.periodStart === input.period.start ? { ...r, periodEnd: input.period.end } : r,
    );
    expect(() => assessSpecialClauseActivation(input)).toThrow(/invalid special-clause assessment period/);
  });
  it("[AT-020] 月一般値超には臨時事情・時期/内容/相手方・健康措置の資料を要求する", () => {
    const result = assessSpecialClauseActivation(base());
    expect(result).toMatchObject({
      required: true,
      monthlyExceeded: true,
      annualExceeded: false,
      monthlyOvertimeSeconds: 46 * HOUR,
      annualOvertimeSeconds: 76 * HOUR,
      status: "documented",
      issues: [],
    });
  });

  it("月45hちょうど・年360h以下なら特別条項発動を要求しない", () => {
    const { activation: _unused, ...input } = base();
    expect(
      assessSpecialClauseActivation({ ...input, figures: [row(1, 10), row(2, 10), row(3, 10), row(4, 45)] }),
    ).toMatchObject({ required: false, status: "not_required" });
  });

  it("[AT-020] 月は一般値以内でも年だけ超過する場合に資料を要求し、休日労働を年時間外へ混ぜない", () => {
    const figures = Array.from({ length: 10 }, (_, index) => row(index + 1, index === 9 ? 1 : 40));
    figures[0]!.legalHolidaySeconds = 10 * HOUR;
    const input = {
      ...base(),
      period: { start: "2026-10-01", end: "2026-10-31" },
      figures,
      activation: { ...activation(), periodStart: "2026-10-01", procedureAt: at("2026-10-02") },
      now: at("2026-11-01"),
      firstAnnualExcessAt: at("2026-10-03"),
    };
    expect(assessSpecialClauseActivation(input)).toMatchObject({
      required: true,
      monthlyExceeded: false,
      annualExceeded: true,
      annualOvertimeSeconds: 361 * HOUR,
      status: "documented",
    });
  });

  it("発動資料が欠けてもreview理由で正常化せず、違反の記録という別状態にする", () => {
    const { activation: _unused, ...input } = base();
    expect(assessSpecialClauseActivation(input)).toMatchObject({
      status: "incomplete",
      activation: null,
      issues: ["activation_missing"],
    });
    expect(
      assessSpecialClauseActivation({
        ...input,
        violationRecordReason: "発動手続を立証できない事実を記録。是正と支払を別に対応",
      }),
    ).toMatchObject({ status: "violation_recorded", activation: null, issues: ["activation_missing"] });
  });

  it("事後手続・初超過時刻不明・文書項目不足をdocumentedにしない", () => {
    const late = { ...base(), activation: { ...activation(), procedureAt: at("2026-04-21") } };
    expect(assessSpecialClauseActivation(late)).toMatchObject({
      status: "incomplete",
      issues: ["procedure_after_excess"],
    });
    expect(assessSpecialClauseActivation({ ...late, violationRecordReason: "事後手続だった事実を記録" }).status).toBe(
      "violation_recorded",
    );
    const { firstMonthlyExcessAt: _time, ...unknown } = base();
    expect(assessSpecialClauseActivation(unknown)).toMatchObject({
      status: "incomplete",
      issues: ["chronology_unconfirmed"],
    });
    for (const field of [
      "reference",
      "temporaryReason",
      "procedureContent",
      "procedureParties",
      "healthMeasureReference",
    ] as const) {
      expect(assessSpecialClauseActivation({ ...base(), activation: { ...activation(), [field]: " " } }).status).toBe(
        "incomplete",
      );
    }
  });

  it("違う社員/期間や未来の手続時刻はreview理由でも関連付けを許さない", () => {
    for (const record of [
      { ...activation(), employeeId: "22222222-2222-4222-8222-222222222222" },
      { ...activation(), periodStart: "2026-03-01" },
      { ...activation(), procedureAt: at("2026-05-02") },
    ]) {
      expect(
        assessSpecialClauseActivation({ ...base(), activation: record, violationRecordReason: "確認済という入力" })
          .status,
      ).toBe("incomplete");
    }
  });

  it("上限違反・特別条項なしを発動書類で合法化しない", () => {
    const findings: Finding[] = [
      { code: "law_monthly_100h", severity: "violation", periodStart: "2026-04-01", detail: { seconds: 100 * HOUR } },
    ];
    expect(assessSpecialClauseActivation({ ...base(), findings }).status).toBe("incomplete");
    expect(
      assessSpecialClauseActivation({ ...base(), findings, violationRecordReason: "100h違反を記録" }),
    ).toMatchObject({ status: "violation_recorded", issues: ["limit_violation"] });
    const { special: _special, ...ordinary } = agreement;
    expect(assessSpecialClauseActivation({ ...base(), agreement: ordinary })).toMatchObject({
      status: "incomplete",
      issues: ["special_clause_absent"],
    });
  });

  it("年初からの履歴欠落・上限適用不明はreview理由で補完しない", () => {
    const input = base();
    expect(
      assessSpecialClauseActivation({ ...input, figures: input.figures.slice(1), violationRecordReason: "概算確認" })
        .status,
    ).toBe("incomplete");
    expect(
      assessSpecialClauseActivation({
        ...input,
        findings: [{ code: "history_incomplete", severity: "warning", periodStart: "2026-04-01", detail: {} }],
      }),
    ).toMatchObject({ status: "incomplete", issues: ["history_incomplete"] });
  });

  it("入力を変更せず、同じ入力から同じ判断と記録を返す", () => {
    const input = base(),
      before = JSON.stringify(input);
    expect(assessSpecialClauseActivation(input)).toEqual(assessSpecialClauseActivation(input));
    expect(JSON.stringify(input)).toBe(before);
  });
});
