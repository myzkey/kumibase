import { createJpRules } from "@kumibase/jp";
import { describe, expect, it } from "vitest";

import { balanceOn, computeLedger, type Grant, hoursPerDayFromScheduled, mandatoryLeaveStatus } from "./index.ts";

describe("年次有給休暇の境界", () => {
  it("協定2時間単位は1時間取得を拒否し、未確認旧協定を1時間と推測しない", () => {
    const params = {
      grants: [{ id: "unit", date: "2026-04-01", days: 10, expiresOn: "2028-04-01" }],
      hoursPerDay: 8,
      unitHours: 1,
      yearStarts: ["2026-04-01"],
      rules: createJpRules({ sme: true, specialMeasureWorkplace: false }).annualLeave,
      usages: [{ id: "u", date: "2026-04-02", unit: "hours" as const, hours: 1 }],
    };
    expect(computeLedger({ ...params, unitHours: 2 }).errors).toEqual([{ code: "invalid_hours", usageId: "u" }]);
    expect(computeLedger({ ...params, unitHours: null }).errors).toEqual([
      { code: "hourly_unit_unconfirmed", usageId: "u" },
    ]);
    const legacyParams: Partial<typeof params> = { ...params };
    delete legacyParams.unitHours;
    const legacy: unknown = Reflect.apply(computeLedger, null, [legacyParams]);
    expect(legacy).toMatchObject({ errors: [{ code: "hourly_unit_unconfirmed", usageId: "u" }] });
    expect(computeLedger({ ...params, unitHours: 1, unitHoursHistory: [] }).errors).toEqual([
      { code: "hourly_unit_unconfirmed", usageId: "u" },
    ]);
    expect(computeLedger({ ...params, unitHours: 2, usages: [{ ...params.usages[0]!, hours: 2 }] }).errors).toEqual([]);
    const usages = [
      { id: "past", date: "2026-04-02", unit: "hours" as const, hours: 1 },
      { id: "new", date: "2026-04-03", unit: "hours" as const, hours: 1 },
    ];
    expect(
      computeLedger({
        ...params,
        unitHours: 2,
        unitHoursHistory: [
          { effectiveFrom: "2026-04-01", unitHours: 1 },
          { effectiveFrom: "2026-04-03", unitHours: 2 },
        ],
        usages,
      }).errors,
    ).toEqual([{ code: "invalid_hours", usageId: "new" }]);
  });
  const leaveRules = createJpRules({ sme: false, specialMeasureWorkplace: false }).annualLeave;

  const grant: Grant = { id: "g", date: "2025-10-01", days: 1, expiresOn: "2027-10-01" };
  const base = { grants: [grant], hoursPerDay: 8, unitHours: 1, yearStarts: ["2025-10-01"], rules: leaveRules };

  it("[LL-9.6] 時効の前日は使え、当日は使えない", () => {
    expect(computeLedger({ ...base, usages: [{ id: "u", date: "2027-09-30", unit: "day" }] }).errors).toEqual([]);
    expect(computeLedger({ ...base, usages: [{ id: "u", date: "2027-10-01", unit: "day" }] }).errors).toEqual([
      { code: "insufficient_balance", usageId: "u" },
    ]);
  });

  it("[LL-9.8] 時間単位の時間数の検証と、制度の施行前の取得", () => {
    const errorsOf = (hours: number | undefined) =>
      computeLedger({
        ...base,
        usages: [{ id: "u", date: "2025-11-01", unit: "hours", ...(hours === undefined ? {} : { hours }) }],
      }).errors.map((e) => e.code);
    expect(errorsOf(0)).toEqual(["invalid_hours"]);
    expect(errorsOf(8)).toEqual([]);
    expect(errorsOf(9)).toEqual(["insufficient_balance"]);
    expect(errorsOf(25)).toEqual(["invalid_hours"]);
    expect(errorsOf(undefined)).toEqual(["invalid_hours"]);
    expect(errorsOf(7)).toEqual([]);
    const old = computeLedger({
      ...base,
      grants: [{ id: "o", date: "2009-10-01", days: 10, expiresOn: "2011-10-01" }],
      usages: [{ id: "u", date: "2010-03-15", unit: "hours", hours: 2 }],
    });
    expect(old.errors).toEqual([{ code: "hourly_not_allowed", usageId: "u" }]);
  });

  it("[LL-9.8] 時間に崩した残りから半日は取れない", () => {
    const r = computeLedger({
      ...base,
      usages: [
        { id: "h", date: "2025-11-01", unit: "hours", hours: 4 },
        { id: "half", date: "2025-11-02", unit: "half" },
      ],
    });
    expect(r.errors).toEqual([{ code: "insufficient_balance", usageId: "half" }]);
  });

  it("[LL-9.8] 1日分の時間数は1〜24の整数でなければ例外", () => {
    expect(() => computeLedger({ ...base, hoursPerDay: 0, usages: [] })).toThrow(RangeError);
    expect(() => computeLedger({ ...base, hoursPerDay: 7.5, usages: [] })).toThrow(RangeError);
  });
});

describe("台帳", () => {
  const LARGE = createJpRules({ sme: false, specialMeasureWorkplace: false }).annualLeave;
  const grants: Grant[] = [
    { id: "g1", date: "2024-10-01", days: 10, expiresOn: "2026-10-01" },
    { id: "g2", date: "2025-10-01", days: 11, expiresOn: "2027-10-01" },
  ];
  const base = { grants, hoursPerDay: 8, unitHours: 1, yearStarts: ["2024-10-01", "2025-10-01"], rules: LARGE };

  it("[LL-9.7] 古い付与から充て、足りなければ次の付与にまたがる", () => {
    const usages = [
      ...Array.from({ length: 9 }, (_, i) => ({
        id: `u${i}`,
        date: `2025-11-${String(i + 1).padStart(2, "0")}`,
        unit: "day" as const,
      })),
      { id: "half", date: "2025-12-01", unit: "half" as const },
      { id: "x", date: "2025-12-02", unit: "day" as const },
    ];
    const r = computeLedger({ ...base, usages });
    expect(r.errors).toEqual([]);
    expect(r.allocations.filter((a) => a.usageId === "x")).toEqual([
      { usageId: "x", grantId: "g1", days: 0.5, hours: 0 },
      { usageId: "x", grantId: "g2", days: 0.5, hours: 0 },
    ]);
    expect(balanceOn(r, "2025-12-31")).toEqual({ days: 10.5, hours: 0 });
  });

  it("[LL-9.6] 時効を迎えた付与からは充てない", () => {
    const r = computeLedger({ ...base, usages: [{ id: "u", date: "2026-10-01", unit: "day" }] });
    expect(r.allocations).toEqual([{ usageId: "u", grantId: "g2", days: 1, hours: 0 }]);
    expect(balanceOn(r, "2026-10-01")).toEqual({ days: 10, hours: 0 });
  });

  it("[LL-9.8] 時間単位は1日を崩して充て、1年5日分を上限とする", () => {
    const usages = Array.from({ length: 6 }, (_, i) => ({
      id: `h${i}`,
      date: `2025-11-${String(i + 1).padStart(2, "0")}`,
      unit: "hours" as const,
      hours: 7,
    }));
    const r = computeLedger({ ...base, usages });
    // 7時間 × 5 = 35 時間までは可、6回目で 42 時間 > 40 時間
    expect(r.errors).toEqual([{ code: "hourly_cap_exceeded", usageId: "h5" }]);
    expect(balanceOn(r, "2025-11-30")).toEqual({ days: 21 - 5, hours: 5 });
  });

  it("[LL-9.7] 残りが足りない取得はエラー", () => {
    const r = computeLedger({
      ...base,
      grants: [grants[0]!],
      usages: Array.from({ length: 11 }, (_, i) => ({
        id: `u${i}`,
        date: `2025-01-${String(i + 1).padStart(2, "0")}`,
        unit: "day" as const,
      })),
    });
    expect(r.errors).toEqual([{ code: "insufficient_balance", usageId: "u10" }]);
  });

  it("[LL-9.8] 1日分の時間数は所定労働時間を時間単位に切り上げる", () => {
    expect(hoursPerDayFromScheduled(7.5 * 3600)).toBe(8);
    expect(hoursPerDayFromScheduled(6 * 3600)).toBe(6);
  });
});

describe("年5日の時季指定義務", () => {
  it("法定7日に会社が3日上乗せして10日付与しても法定の時季指定義務対象にしない", () => {
    // MHLW Q3-27: https://jsite.mhlw.go.jp/tokyo-roudoukyoku/content/contents/000427291.pdf pp40-41
    const rules = createJpRules({ sme: true, specialMeasureWorkplace: false }).annualLeave;
    expect(
      mandatoryLeaveStatus({
        grant: { id: "enhanced", date: "2026-04-01", days: 10, expiresOn: "2028-04-01" },
        statutoryGrantDays: 7,
        usages: [],
        rules,
      }),
    ).toMatchObject({ applies: false, requiredDays: 0, remainingDays: 0 });
    expect(() =>
      Reflect.apply(mandatoryLeaveStatus, null, [
        { grant: { id: "unknown", date: "2026-04-01", days: 10, expiresOn: "2028-04-01" }, usages: [], rules },
      ]),
    ).toThrow(/invalid statutory grant days/);
  });
  const LARGE = createJpRules({ sme: false, specialMeasureWorkplace: false }).annualLeave;
  it("[LL-9.9] 10日以上の付与から1年以内に5日。半日は0.5日、時間単位は数えない", () => {
    const grant: Grant = { id: "g", date: "2025-10-01", days: 10, expiresOn: "2027-10-01" };
    const s = mandatoryLeaveStatus({
      grant,
      statutoryGrantDays: 10,
      rules: LARGE,
      usages: [
        { id: "a", date: "2025-11-01", unit: "day" },
        { id: "b", date: "2025-11-02", unit: "half" },
        { id: "c", date: "2025-11-03", unit: "hours", hours: 4 },
        { id: "d", date: "2026-08-15", unit: "day", origin: "planned" },
        { id: "e", date: "2026-10-01", unit: "day" },
      ],
    });
    expect(s).toMatchObject({
      applies: true,
      periodEnd: "2026-10-01",
      requiredDays: 5,
      takenDays: 2.5,
      remainingDays: 2.5,
    });
  });

  it("[LL-9.9] 10日未満の付与や2019年4月より前の付与は対象外", () => {
    expect(
      mandatoryLeaveStatus({
        grant: { id: "g", date: "2025-10-01", days: 7, expiresOn: "2027-10-01" },
        statutoryGrantDays: 7,
        usages: [],
        rules: LARGE,
      }).applies,
    ).toBe(false);
    expect(
      mandatoryLeaveStatus({
        grant: { id: "g", date: "2019-03-01", days: 10, expiresOn: "2021-03-01" },
        statutoryGrantDays: 10,
        usages: [],
        rules: LARGE,
      }).applies,
    ).toBe(false);
  });
});

describe("年休の基準日と雇用条件の履歴", () => {
  const rules = createJpRules({ sme: true, specialMeasureWorkplace: false }).annualLeave;
  const grants: Grant[] = [{ id: "g", date: "2026-04-01", days: 10, expiresOn: "2028-04-01" }];
  const base = { grants, hoursPerDay: 8, unitHours: 1, yearStarts: ["2026-04-01"], rules };

  it("[AT-022] [CAL-001] 将来の予約1日は過去の実績残高を減らさず、予約結果を別に返す", () => {
    const r = computeLedger({
      ...base,
      asOf: "2026-04-01",
      usages: [{ id: "future", date: "2026-12-10", unit: "day" }],
    });
    expect(balanceOn(r, "2026-04-01")).toEqual({ days: 10, hours: 0 });
    expect(r.allocations).toEqual([]);
    expect(r.errors).toEqual([]);
    expect(r.balances[0]!.days).toBe(10);
    expect(r.reservations).toEqual([
      {
        usageId: "future",
        date: "2026-12-10",
        allocations: [{ usageId: "future", grantId: "g", days: 1, hours: 0 }],
        errors: [],
      },
    ]);
    expect(r.projectedBalances[0]!.days).toBe(9);
    expect(balanceOn(r, "2026-12-10")).toEqual({ days: 9, hours: 0 });
  });

  it("[CAL-001] asOf省略の従来呼出でも日付指定残高には後日の消費を混ぜない", () => {
    const r = computeLedger({ ...base, usages: [{ id: "future", date: "2026-12-10", unit: "day" }] });
    expect(balanceOn(r, "2026-04-01")).toEqual({ days: 10, hours: 0 });
    expect(balanceOn(r, "2026-12-10")).toEqual({ days: 9, hours: 0 });
  });

  it("[CAL-001] 年5日の実績と将来予約を区別する", () => {
    const status = mandatoryLeaveStatus({
      grant: grants[0]!,
      statutoryGrantDays: 10,
      rules,
      asOf: "2026-04-01",
      usages: [{ id: "reserved", date: "2026-12-10", unit: "day" }],
    });
    expect(status.takenDays).toBe(0);
    expect(status.remainingDays).toBe(5);
  });

  it("[LL-9.8] [CAL-006] 8→4h変更後も過去7hの取得を有効に保持し、残1hを比例・切上で1hへ換算する", () => {
    const r = computeLedger({
      ...base,
      hoursPerDay: 4,
      unitHours: 1,
      hoursPerDayHistory: [
        { effectiveFrom: "2026-04-01", hoursPerDay: 8 },
        { effectiveFrom: "2026-07-01", hoursPerDay: 4 },
      ],
      usages: [{ id: "historic", date: "2026-04-10", unit: "hours", hours: 7 }],
    });
    expect(r.errors).toEqual([]);
    expect(r.allocations).toEqual([{ usageId: "historic", grantId: "g", days: 0, hours: 7 }]);
    expect(balanceOn(r, "2026-04-10")).toEqual({ days: 9, hours: 1 });
    expect(balanceOn(r, "2026-07-01")).toEqual({ days: 9, hours: 1 });
    expect(r.conversionAdjustments).toContainEqual({
      date: "2026-07-01",
      grantId: "g",
      oldHoursPerDay: 8,
      newHoursPerDay: 4,
      beforeHours: 1,
      afterHours: 1,
    });
  });

  it("[LL-9.8] [AT-026] [CAL-006] H21基発1005第1号の例: 3日3hを8→4h変更で3日2hへ換算する", () => {
    const r = computeLedger({
      ...base,
      grants: [{ ...grants[0]!, days: 4 }],
      hoursPerDayHistory: [
        { effectiveFrom: "2026-04-01", hoursPerDay: 8 },
        { effectiveFrom: "2026-07-01", hoursPerDay: 4 },
      ],
      usages: [{ id: "five", date: "2026-04-10", unit: "hours", hours: 5 }],
    });
    expect(balanceOn(r, "2026-06-30")).toEqual({ days: 3, hours: 3 });
    expect(balanceOn(r, "2026-07-01")).toEqual({ days: 3, hours: 2 });
  });

  it("[CAL-006] 1日時間の変更で時間年休の年上限をリセットしない", () => {
    const usages = [1, 2, 3, 4].map((d) => ({
      id: `full-${d}`,
      date: `2026-04-0${d}`,
      unit: "hours" as const,
      hours: 8,
    }));
    const r = computeLedger({
      ...base,
      hoursPerDayHistory: [
        { effectiveFrom: "2026-04-01", hoursPerDay: 8 },
        { effectiveFrom: "2026-07-01", hoursPerDay: 4 },
      ],
      usages: [
        ...usages,
        { id: "five", date: "2026-04-10", unit: "hours", hours: 5 },
        { id: "remainder", date: "2026-07-10", unit: "hours", hours: 2 },
        { id: "over", date: "2026-07-11", unit: "hours", hours: 1 },
      ],
    });
    expect(r.errors).toEqual([{ usageId: "over", code: "hourly_cap_exceeded" }]);
    expect(r.allocations.filter((a) => a.usageId === "remainder")).toEqual([
      { usageId: "remainder", grantId: "g", days: 0, hours: 2 },
    ]);
  });

  it("[CAL-006] 変更前を含まない換算履歴は、過去取得の推測換算をせず拒否する", () => {
    expect(() =>
      computeLedger({
        ...base,
        hoursPerDayHistory: [{ effectiveFrom: "2026-07-01", hoursPerDay: 4 }],
        usages: [{ id: "old", date: "2026-04-10", unit: "hours", hours: 7 }],
      }),
    ).toThrow("history must cover");
  });

  it("[LL-9.8] 時間年休の年の起点が欠落・重複していれば黙って上限をリセットしない", () => {
    const usage = { id: "h", date: "2027-05-01", unit: "hours" as const, hours: 1 };
    expect(computeLedger({ ...base, usages: [usage] }).errors).toEqual([{ usageId: "h", code: "hourly_year_missing" }]);
    expect(() => computeLedger({ ...base, yearStarts: ["2026-04-01", "2026-10-01"], usages: [] })).toThrow(
      "must not overlap",
    );
  });

  it("[CAL-001] 入力を変更せず、同日取得の入力順を変えても同じ充当・残高になる", () => {
    const usages = [
      { id: "b", date: "2026-04-10", unit: "half" as const },
      { id: "a", date: "2026-04-10", unit: "hours" as const, hours: 1 },
    ];
    const before = JSON.stringify({ grants, usages });
    const first = computeLedger({ ...base, usages });
    const second = computeLedger({ ...base, usages: usages.toReversed() });
    expect(first).toEqual(second);
    expect(JSON.stringify({ grants, usages })).toBe(before);
  });
});

it("[LL-9.8] 時間年休の取得日の所定が平均換算より長くても、1日換算値で取得時間を制限しない", () => {
  const rules = createJpRules({ sme: true, specialMeasureWorkplace: false }).annualLeave;
  const result = computeLedger({
    grants: [{ id: "g", date: "2026-04-01", days: 10, expiresOn: "2028-04-01" }],
    usages: [{ id: "long-day", date: "2026-04-10", unit: "hours", hours: 10 }],
    hoursPerDay: 8,
    unitHours: 1,
    yearStarts: ["2026-04-01"],
    rules,
  });
  expect(result.errors).toEqual([]);
  expect(result.allocations).toEqual([{ usageId: "long-day", grantId: "g", days: 0, hours: 10 }]);
  expect(balanceOn(result, "2026-04-10")).toEqual({ days: 8, hours: 6 });
});
