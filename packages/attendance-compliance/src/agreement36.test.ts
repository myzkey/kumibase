import { addDays, anniversaryAfterMonths, HOUR } from "@kumibase/datetime";
import { createJpRules } from "@kumibase/jp";
import { describe, expect, it } from "vitest";

import { type Agreement36, evaluateAgreement36, type MonthFigures } from "./index.ts";

const h = (hours: number) => hours * HOUR;

describe("36協定の境界", () => {
  const rules = createJpRules({ sme: false, specialMeasureWorkplace: false }).overtimeLimits;
  const special: Agreement36 = {
    id: "a",
    periodStart: "2026-04-01",
    general: { monthly: h(45), annual: h(360) },
    special: { monthlyWithHoliday: h(99), annual: h(720), maxMonthsOverGeneral: 6 },
  };
  const monthsOf = (seconds: number[], from = "2026-04-01"): MonthFigures[] =>
    seconds.map((s, i) => {
      const start = anniversaryAfterMonths(from, i);
      return {
        periodStart: start,
        periodEnd: addDays(anniversaryAfterMonths(start, 1), -1),
        overtimeSeconds: s,
        legalHolidaySeconds: 0,
      };
    });
  const codesOf = (months: MonthFigures[]) =>
    evaluateAgreement36({ agreement: special, months, rules }).map((f) => f.code);

  it("時間外を認めない休日専用協定は0秒を上限接近とせず、1秒の時間外は超過にする", () => {
    const agreement = { id: "holiday-only", periodStart: "2026-04-01", general: { monthly: 0, annual: 0 } };
    const evaluate = (seconds: number) =>
      evaluateAgreement36({ agreement, months: monthsOf([seconds]), rules }).map((f) => f.code);
    expect(evaluate(0)).not.toContain("approaching_monthly");
    expect(evaluate(0)).not.toContain("approaching_annual");
    expect(evaluate(1)).toContain("monthly_over_agreement");
    expect(evaluate(1)).toContain("annual_over_agreement");
  });

  it("[LL-10.3] [AT-018] 月100時間ちょうどは違反、1秒少なければ違反でない", () => {
    expect(codesOf(monthsOf([h(100)]))).toContain("law_monthly_100h");
    expect(codesOf(monthsOf([h(100) - 1]))).not.toContain("law_monthly_100h");
  });

  it("[LL-10.4] 2か月平均80時間ちょうどは違反でなく、1秒でも超えれば違反", () => {
    expect(codesOf(monthsOf([h(80), h(80)]))).not.toContain("law_multi_month_average_80h");
    expect(codesOf(monthsOf([h(80), h(80) + 2]))).toContain("law_multi_month_average_80h");
  });

  it("[LL-10.5] [LL-10.7] 年720時間ちょうどは違反でなく、年の上限の8割で予兆を出す", () => {
    const c = codesOf(monthsOf(Array.from({ length: 12 }, () => h(60))));
    expect(c).not.toContain("law_annual_720h");
    expect(c).toContain("approaching_annual");
  });

  it("[LL-10.7] 経過日数が7日未満なら見込みを出さない", () => {
    const at = (elapsedDays: number) =>
      evaluateAgreement36({
        agreement: special,
        months: monthsOf([h(11)]),
        rules,
        inProgress: { elapsedDays, totalDays: 30 },
      }).map((f) => f.code);
    expect(at(7)).toContain("projected_monthly_over");
    expect(at(6)).not.toContain("projected_monthly_over");
  });
});

describe("36協定", () => {
  const LARGE = createJpRules({ sme: false, specialMeasureWorkplace: false }).overtimeLimits;
  const SME = createJpRules({ sme: true, specialMeasureWorkplace: false }).overtimeLimits;

  const months = (start: number, values: [number, number][], year = 2026): MonthFigures[] =>
    values.map(([ot, hol], i) => {
      const mth = start + i;
      const y = year + Math.floor((mth - 1) / 12);
      const mm = ((mth - 1) % 12) + 1;
      const first = `${y}-${String(mm).padStart(2, "0")}-01`;
      return {
        periodStart: first,
        periodEnd: addDays(anniversaryAfterMonths(first, 1), -1),
        overtimeSeconds: h(ot),
        legalHolidaySeconds: h(hol),
      };
    });

  const basic: Agreement36 = { id: "a", periodStart: "2026-04-01", general: { monthly: h(45), annual: h(360) } };
  const special: Agreement36 = {
    ...basic,
    special: { monthlyWithHoliday: h(90), annual: h(600), maxMonthsOverGeneral: 6 },
  };
  const codes = (f: ReturnType<typeof evaluateAgreement36>) => f.map((x) => x.code);
  it("[LL-10.2] 特別条項が無ければ、協定の月の上限超えは違反", () => {
    const f = evaluateAgreement36({ agreement: basic, months: months(4, [[46, 0]]), rules: LARGE });
    expect(codes(f)).toContain("monthly_over_agreement");
  });

  it("[LL-10.7] 上限の8割から予兆を出す", () => {
    const f = evaluateAgreement36({ agreement: basic, months: months(4, [[36, 0]]), rules: LARGE });
    expect(codes(f)).toEqual(["approaching_monthly", "history_incomplete"]);
  });

  it("[LL-10.2] 特別条項では、限度時間を超えた月が上限回数を超えたら違反", () => {
    const f = evaluateAgreement36({
      agreement: special,
      months: months(
        4,
        Array.from({ length: 7 }, () => [50, 0] as [number, number]),
      ),
      rules: LARGE,
    });
    expect(f.filter((x) => x.code === "months_over_general_exceeded")).toHaveLength(1);
    expect(f.find((x) => x.code === "months_over_general_exceeded")!.periodStart).toBe("2026-10-01");
  });

  it("[LL-10.3] 時間外と休日労働の合計が月100時間以上は、協定にかかわらず法違反", () => {
    const f = evaluateAgreement36({ agreement: special, months: months(4, [[80, 20]]), rules: LARGE });
    expect(codes(f)).toEqual(expect.arrayContaining(["law_monthly_100h", "monthly_with_holiday_over_agreement"]));
    const ok = evaluateAgreement36({ agreement: special, months: months(4, [[79, 20]]), rules: LARGE });
    expect(codes(ok)).not.toContain("law_monthly_100h");
  });

  it("[LL-10.4] 2〜6か月平均80時間超は違反。前の協定も上限の対象なら、その期間の月も含めて判定する", () => {
    // 平30.12.28 基発1228第15号 答8: 協定の対象期間をまたいで適用する
    const f = evaluateAgreement36({
      agreement: special,
      months: months(3, [
        [85, 0],
        [70, 10],
      ]),
      rules: LARGE,
      limitsApplyFrom: "2025-04-01",
    });
    expect(f.find((x) => x.code === "law_multi_month_average_80h")).toMatchObject({
      periodStart: "2026-04-01",
      detail: { months: 2 },
    });
  });

  it("[LL-10.4] 上限が適用されないと確認された期間の月は、複数月平均に含めない", () => {
    const f = evaluateAgreement36({
      agreement: special,
      months: months(3, [
        [85, 0],
        [70, 10],
      ]),
      rules: LARGE,
      limitsApplyFrom: "2026-04-01",
    });
    expect(codes(f)).not.toContain("law_multi_month_average_80h");
  });

  it("[LL-10.6] 施行日をまたぐ期間の協定は、起算日から1年間は法律上の上限を適用しない(経過措置)", () => {
    // 平成30年法律第71号附則2条、平30.9.7 基発0907第1号 第2の14
    const transitional: Agreement36 = { ...special, periodStart: "2018-10-01" };
    const m = months(4, [[90, 15]], 2019);
    expect(codes(evaluateAgreement36({ agreement: transitional, months: m, rules: LARGE }))).not.toContain(
      "law_monthly_100h",
    );
    const next: Agreement36 = { ...special, periodStart: "2019-10-01" };
    expect(
      codes(evaluateAgreement36({ agreement: next, months: months(10, [[90, 15]], 2019), rules: LARGE })),
    ).toContain("law_monthly_100h");
  });

  it("[LL-10.8] 月度が連続していなければ例外", () => {
    const [apr, , jun] = months(4, [
      [1, 0],
      [1, 0],
      [1, 0],
    ]);
    expect(() => evaluateAgreement36({ agreement: basic, months: [apr!, jun!], rules: LARGE })).toThrow(RangeError);
  });

  it("[LL-10.5] 年の上限は特別条項の年の値で判定し、720時間超は法違反", () => {
    const f = evaluateAgreement36({
      agreement: { ...special, special: { ...special.special!, annual: h(720) } },
      months: months(
        4,
        Array.from({ length: 12 }, () => [61, 0] as [number, number]),
      ),
      rules: LARGE,
    });
    expect(codes(f)).toEqual(expect.arrayContaining(["annual_over_agreement", "law_annual_720h"]));
  });

  it("[LL-10.1] 協定の内容が法定の上限を超えていれば指摘する", () => {
    const bad: Agreement36 = {
      ...basic,
      general: { monthly: h(50), annual: h(360) },
      special: { monthlyWithHoliday: h(100), annual: h(720), maxMonthsOverGeneral: 6 },
    };
    const f = evaluateAgreement36({ agreement: bad, months: [], rules: LARGE });
    expect(codes(f)).toEqual(["agreement_general_exceeds_law", "agreement_special_exceeds_law"]);
  });

  it("[LL-10.1] 1年単位の変形労働時間制の対象者は42時間・320時間", () => {
    const f = evaluateAgreement36({ agreement: { ...basic, yearlyVariable: true }, months: [], rules: LARGE });
    expect(codes(f)).toEqual(["agreement_general_exceeds_law"]);
  });

  it("[LL-10.6] 中小企業は2020年3月まで法律上の上限が適用されない", () => {
    const agreement: Agreement36 = { ...special, periodStart: "2019-04-01" };
    const m = months(4, [[90, 15]], 2019);
    expect(codes(evaluateAgreement36({ agreement, months: m, rules: SME }))).not.toContain("law_monthly_100h");
    expect(codes(evaluateAgreement36({ agreement, months: m, rules: LARGE }))).toContain("law_monthly_100h");
  });

  it("[LL-10.7] 進行中の月は日割りで見込みを出す", () => {
    const f = evaluateAgreement36({
      agreement: basic,
      months: months(4, [[20, 0]]),
      rules: LARGE,
      inProgress: { elapsedDays: 10, totalDays: 30 },
    });
    expect(codes(f)).toContain("projected_monthly_over");
  });
});

describe("協定更新と履歴の完全性", () => {
  const rules = createJpRules({ sme: true, specialMeasureWorkplace: false }).overtimeLimits;
  const agreement: Agreement36 = {
    id: "renewal",
    periodStart: "2026-04-01",
    general: { monthly: h(45), annual: h(360) },
    special: { monthlyWithHoliday: h(99), annual: h(720), maxMonthsOverGeneral: 6 },
  };
  const figures = (start: string, overtime: number): MonthFigures => ({
    periodStart: start,
    periodEnd: addDays(anniversaryAfterMonths(start, 1), -1),
    overtimeSeconds: h(overtime),
    legalHolidaySeconds: 0,
  });

  it("[LL-10.4] [AT-017] [CAL-002] 通常呼出でも前年協定の3月90hと更新後4月90hを平均し違反を検出する", () => {
    const result = evaluateAgreement36({
      agreement,
      rules,
      months: [figures("2026-03-01", 90), figures("2026-04-01", 90)],
    });
    expect(result).toContainEqual(
      expect.objectContaining({
        code: "law_multi_month_average_80h",
        periodStart: "2026-04-01",
        detail: { months: 2, averageSeconds: h(90) },
      }),
    );
    expect(result.some((f) => f.code === "history_incomplete")).toBe(true);
  });

  it("[LL-10.4] [CAL-002] 前5月がなければ0時間とみなさず、履歴不足を返す", () => {
    const result = evaluateAgreement36({ agreement, rules, months: [figures("2026-04-01", 0)] });
    expect(result).toContainEqual(expect.objectContaining({ code: "history_incomplete", severity: "warning" }));
  });

  it("[CAL-002] 前5月と当年開始からの実績が揃っていれば履歴不足を返さない", () => {
    const months = ["2025-11-01", "2025-12-01", "2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01"].map((d) =>
      figures(d, 0),
    );
    expect(evaluateAgreement36({ agreement, rules, months })).toEqual([]);
  });

  it("[LL-10.6] [CAL-002] 施行直後の前協定の適用が不明なら違反なしと断定しない", () => {
    const a = { ...agreement, periodStart: "2020-05-01" };
    const months = [figures("2020-04-01", 90), figures("2020-05-01", 90)];
    const result = evaluateAgreement36({ agreement: a, rules, months });
    expect(result.some((f) => f.code === "history_incomplete")).toBe(true);
    expect(result.some((f) => f.code === "law_multi_month_average_80h")).toBe(false);
    const explicit = evaluateAgreement36({
      agreement: a,
      rules,
      months: [{ ...months[0]!, limitsApplicable: true }, months[1]!],
    });
    expect(explicit.some((f) => f.code === "law_multi_month_average_80h")).toBe(true);
  });

  it("[LL-10.6] [CAL-002] 確認済みの初適用日より前の月がなくても判定できる", () => {
    const a = { ...agreement, periodStart: "2020-04-01" };
    const result = evaluateAgreement36({
      agreement: a,
      rules,
      months: [figures("2020-04-01", 0)],
      limitsApplyFrom: "2020-04-01",
    });
    expect(result).toEqual([]);
  });

  it("[CAL-002] 1日だけの実績を1月として平均する入力は拒否する", () => {
    expect(() =>
      evaluateAgreement36({ agreement, rules, months: [{ ...figures("2026-04-01", 0), periodEnd: "2026-04-01" }] }),
    ).toThrow(RangeError);
  });
});

describe("2〜6月の平均の独立境界値", () => {
  const rules = createJpRules({ sme: true, specialMeasureWorkplace: false }).overtimeLimits;
  const agreement: Agreement36 = {
    id: "a",
    periodStart: "2026-01-01",
    general: { monthly: h(45), annual: h(360) },
    special: { monthlyWithHoliday: h(99), annual: h(720), maxMonthsOverGeneral: 6 },
  };
  it("[LL-10.4] [AT-018] 2〜6月いずれも平均80hちょうどは可、実績1秒増で超過を検出する", () => {
    for (let span = 2; span <= 6; span++) {
      const months = Array.from({ length: span }, (_, index) => {
        const start = anniversaryAfterMonths("2026-01-01", index);
        return {
          periodStart: start,
          periodEnd: addDays(anniversaryAfterMonths(start, 1), -1),
          overtimeSeconds: h(80),
          legalHolidaySeconds: 0,
        };
      });
      const exact = evaluateAgreement36({ agreement, months, rules, limitsApplyFrom: "2026-01-01" });
      expect(exact.some((finding) => finding.code === "law_multi_month_average_80h")).toBe(false);
      months.at(-1)!.overtimeSeconds += 1;
      const over = evaluateAgreement36({ agreement, months, rules, limitsApplyFrom: "2026-01-01" });
      expect(over.some((finding) => finding.code === "law_multi_month_average_80h")).toBe(true);
    }
  });
});

it("36協定は年だけ特別条項・月45h超0回を数値判定できる（厚労省Q&A2-29）", () => {
  const rules = createJpRules({ sme: true, specialMeasureWorkplace: false }).overtimeLimits;
  const agreement: Agreement36 = {
    id: "annual-only",
    periodStart: "2026-01-01",
    general: { monthly: h(45), annual: h(360) },
    special: { monthlyWithHoliday: h(99), annual: h(600), maxMonthsOverGeneral: 0 },
  };
  const months = Array.from({ length: 12 }, (_, index) => {
    const start = anniversaryAfterMonths("2026-01-01", index);
    return {
      periodStart: start,
      periodEnd: addDays(anniversaryAfterMonths(start, 1), -1),
      overtimeSeconds: h(40),
      legalHolidaySeconds: 0,
    };
  });
  const result = evaluateAgreement36({ agreement, months, rules, limitsApplyFrom: "2026-01-01" });
  expect(result.some((finding) => finding.severity === "violation")).toBe(false);
  months[0]!.overtimeSeconds = h(46);
  expect(
    evaluateAgreement36({ agreement, months, rules, limitsApplyFrom: "2026-01-01" }).some(
      (finding) => finding.code === "months_over_general_exceeded",
    ),
  ).toBe(true);
});
