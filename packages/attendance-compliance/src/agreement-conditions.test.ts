import { describe, expect, it } from "vitest";

import {
  evaluateAgreementConditions,
  validateAgreementConditions,
  type AgreementDayFigures,
  type EvaluateAgreementConditionsParams,
} from "./agreement-conditions.ts";

const HOUR = 3600;
const employee = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  other = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const raw = () => ({
  generalDailyOvertimeSeconds: 2 * HOUR,
  specialDailyOvertimeSeconds: 4 * HOUR,
  employeeIds: [employee],
  holidayWork: { maxDaysPerMonth: 1, maxSecondsPerDay: 3 * HOUR, windows: [{ start: 9 * HOUR, end: 12 * HOUR }] },
});
const day = (changes: Partial<AgreementDayFigures> = {}): AgreementDayFigures => ({
  date: "2026-04-05",
  overtimeSeconds: 0,
  holidayIntervals: [],
  ...changes,
});
const base = (): EvaluateAgreementConditionsParams => ({
  conditions: validateAgreementConditions(raw()),
  employeeId: employee,
  periodStart: "2026-04-01",
  days: [day()],
});

describe("会社が定めた36協定の日別・休日条件", () => {
  it("条件を深く凍結した独立コピーにし元オブジェクトの後日変更から保護する", () => {
    const input = raw(),
      result = validateAgreementConditions(input);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.employeeIds)).toBe(true);
    expect(Object.isFrozen(result.holidayWork)).toBe(true);
    expect(Object.isFrozen(result.holidayWork?.windows)).toBe(true);
    expect(Object.isFrozen(result.holidayWork?.windows[0])).toBe(true);
    input.generalDailyOvertimeSeconds = 0;
    input.employeeIds.push(other);
    input.holidayWork.windows[0]!.start = 0;
    expect(result.generalDailyOvertimeSeconds).toBe(2 * HOUR);
    expect(result.employeeIds).toEqual([employee]);
    expect(result.holidayWork?.windows).toEqual([{ start: 9 * HOUR, end: 12 * HOUR }]);
    expect(Reflect.set(result, "generalDailyOvertimeSeconds", 0)).toBe(false);
  });
  it("0秒上限・全員対象・休日不可と、24時終端・最大31日の境界を受け入れる", () => {
    expect(
      validateAgreementConditions({
        generalDailyOvertimeSeconds: 0,
        specialDailyOvertimeSeconds: null,
        employeeIds: null,
        holidayWork: null,
      }),
    ).toEqual({
      generalDailyOvertimeSeconds: 0,
      specialDailyOvertimeSeconds: null,
      employeeIds: null,
      holidayWork: null,
    });
    const result = validateAgreementConditions({
      ...raw(),
      generalDailyOvertimeSeconds: 86400,
      specialDailyOvertimeSeconds: 86400,
      holidayWork: { maxDaysPerMonth: 31, maxSecondsPerDay: 86400, windows: [{ start: 0, end: 86400 }] },
    });
    expect(result.holidayWork?.windows).toEqual([{ start: 0, end: 86400 }]);
  });
  it("不明・欠落・不正な上限や空/重複/不正UUIDの対象者を拒否する", () => {
    const invalid: unknown[] = [
      null,
      [],
      {},
      { ...raw(), generalDailyOvertimeSeconds: -1 },
      { ...raw(), generalDailyOvertimeSeconds: 1.5 },
      { ...raw(), generalDailyOvertimeSeconds: Infinity },
      { ...raw(), generalDailyOvertimeSeconds: 86401 },
      { ...raw(), specialDailyOvertimeSeconds: 2 * HOUR - 1 },
      { ...raw(), specialDailyOvertimeSeconds: undefined },
      { ...raw(), specialDailyOvertimeSeconds: NaN },
      { ...raw(), employeeIds: [] },
      { ...raw(), employeeIds: ["not-a-uuid"] },
      { ...raw(), employeeIds: [employee, employee.toUpperCase()] },
      { ...raw(), employeeIds: undefined },
      { ...raw(), holidayWork: undefined },
      { ...raw(), extraCondition: true },
    ];
    for (const input of invalid)
      expect(() => validateAgreementConditions(input)).toThrow(/invalid agreement conditions/);
  });
  it("休日の日数/秒数/時間帯の不正、重複、9区間、日跨ぎ省略を拒否する", () => {
    const work = raw().holidayWork;
    const invalid: unknown[] = [
      { ...work, maxDaysPerMonth: 0 },
      { ...work, maxDaysPerMonth: 32 },
      { ...work, maxDaysPerMonth: 1.5 },
      { ...work, maxSecondsPerDay: 0 },
      { ...work, maxSecondsPerDay: 86401 },
      { ...work, maxSecondsPerDay: 1.5 },
      { ...work, windows: [] },
      { ...work, windows: Array.from({ length: 9 }, (_, i) => ({ start: i * 2, end: i * 2 + 1 })) },
      {
        ...work,
        windows: [
          { start: 0, end: 2 },
          { start: 1, end: 3 },
        ],
      },
      {
        ...work,
        windows: [
          { start: 0, end: 1 },
          { start: 0, end: 1 },
        ],
      },
      { ...work, windows: [{ start: 1, end: 1 }] },
      { ...work, windows: [{ start: 23 * HOUR, end: HOUR }] },
      { ...work, windows: [{ start: -1, end: 1 }] },
      { ...work, windows: [{ start: 0, end: 86401 }] },
      { ...work, windows: [{ start: 0.5, end: 1 }] },
      { ...work, windows: [{ start: 0, end: 1, ignored: true }] },
    ];
    for (const holidayWork of invalid)
      expect(() => validateAgreementConditions({ ...raw(), holidayWork })).toThrow(/invalid agreement conditions/);
  });
  it("日別上限丁度は許容し、1秒超は勤務日の違反として返す", () => {
    expect(evaluateAgreementConditions({ ...base(), days: [day({ overtimeSeconds: 2 * HOUR })] })).toEqual([]);
    expect(evaluateAgreementConditions({ ...base(), days: [day({ overtimeSeconds: 2 * HOUR + 1 })] })).toEqual([
      {
        code: "daily_over_agreement",
        severity: "violation",
        periodStart: "2026-04-01",
        detail: { date: "2026-04-05", overtimeSeconds: 2 * HOUR + 1, limit: 2 * HOUR, limitKind: "general" },
      },
    ]);
  });
  it("特別日上限は明示発動時だけ使い、特別値がなければ一般値を維持する", () => {
    const days = [day({ overtimeSeconds: 4 * HOUR })];
    expect(evaluateAgreementConditions({ ...base(), days })).toHaveLength(1);
    expect(evaluateAgreementConditions({ ...base(), days, useSpecialDaily: true })).toEqual([]);
    expect(
      evaluateAgreementConditions({
        ...base(),
        days: [day({ overtimeSeconds: 4 * HOUR + 1 })],
        useSpecialDaily: true,
      })[0],
    ).toMatchObject({ code: "daily_over_agreement", detail: { limit: 4 * HOUR, limitKind: "special" } });
    expect(
      evaluateAgreementConditions({
        ...base(),
        conditions: validateAgreementConditions({ ...raw(), specialDailyOvertimeSeconds: null }),
        days,
        useSpecialDaily: true,
      })[0],
    ).toMatchObject({ detail: { limit: 2 * HOUR, limitKind: "general" } });
  });
  it("対象社員は正規化して比較し、対象外の時間外/休日労働だけを検出する", () => {
    expect(
      evaluateAgreementConditions({
        ...base(),
        employeeId: employee.toUpperCase(),
        days: [day({ overtimeSeconds: 1 })],
      }),
    ).toEqual([]);
    expect(
      evaluateAgreementConditions({ ...base(), employeeId: other, days: [day({ overtimeSeconds: 1 })] })[0],
    ).toMatchObject({ code: "agreement_employee_not_covered", detail: { employeeId: other } });
    expect(
      evaluateAgreementConditions({
        ...base(),
        employeeId: other,
        days: [day({ holidayIntervals: [{ start: 9 * HOUR, end: 9 * HOUR + 1 }] })],
      })[0]?.code,
    ).toBe("agreement_employee_not_covered");
    expect(evaluateAgreementConditions({ ...base(), employeeId: other })).toEqual([]);
    expect(
      evaluateAgreementConditions({
        ...base(),
        employeeId: other,
        conditions: validateAgreementConditions({ ...raw(), employeeIds: null }),
        days: [day({ overtimeSeconds: 1 })],
      }),
    ).toEqual([]);
  });
  it("休日不可は1秒でも拒否し、休日労働なしの日は違反にしない", () => {
    const conditions = validateAgreementConditions({ ...raw(), holidayWork: null });
    expect(evaluateAgreementConditions({ ...base(), conditions })).toEqual([]);
    expect(
      evaluateAgreementConditions({ ...base(), conditions, days: [day({ holidayIntervals: [{ start: 0, end: 1 }] })] }),
    ).toEqual([
      {
        code: "holiday_work_not_permitted",
        severity: "violation",
        periodStart: "2026-04-01",
        detail: { date: "2026-04-05" },
      },
    ]);
  });
  it("休日の重複実区間はunionで1回だけ数え、日時間上限の1秒超を検出する", () => {
    const conditions = validateAgreementConditions({
      ...raw(),
      holidayWork: { ...raw().holidayWork, maxSecondsPerDay: 2 * HOUR },
    });
    const intervals = [
      { start: 9 * HOUR, end: 10 * HOUR },
      { start: 9 * HOUR, end: 10 * HOUR },
      { start: 9.5 * HOUR, end: 11 * HOUR },
    ];
    expect(
      evaluateAgreementConditions({ ...base(), conditions, days: [day({ holidayIntervals: intervals })] }),
    ).toEqual([]);
    intervals[2]!.end++;
    expect(
      evaluateAgreementConditions({ ...base(), conditions, days: [day({ holidayIntervals: intervals })] }),
    ).toEqual([
      {
        code: "holiday_hours_over_agreement",
        severity: "violation",
        periodStart: "2026-04-01",
        detail: { date: "2026-04-05", seconds: 7201, limit: 7200 },
      },
    ]);
  });
  it("休日は実労働1秒でも1日とし、上限日数丁度を許容する", () => {
    const conditions = validateAgreementConditions({
      ...raw(),
      holidayWork: { ...raw().holidayWork, maxDaysPerMonth: 2 },
    });
    const dates = ["2026-04-05", "2026-04-12", "2026-04-19"],
      days = dates.map((date) => day({ date, holidayIntervals: [{ start: 9 * HOUR, end: 9 * HOUR + 1 }] }));
    expect(evaluateAgreementConditions({ ...base(), conditions, days: days.slice(0, 2) })).toEqual([]);
    expect(evaluateAgreementConditions({ ...base(), conditions, days })).toEqual([
      {
        code: "holiday_days_over_agreement",
        severity: "violation",
        periodStart: "2026-04-01",
        detail: { count: 3, limit: 2 },
      },
    ]);
  });
  it("許容時間帯は半開で、始端前/終端後の1秒と途中の1秒の穴を検出する", () => {
    for (const interval of [
      { start: 9 * HOUR - 1, end: 10 * HOUR },
      { start: 11 * HOUR, end: 12 * HOUR + 1 },
    ])
      expect(evaluateAgreementConditions({ ...base(), days: [day({ holidayIntervals: [interval] })] })).toEqual([
        {
          code: "holiday_time_outside_agreement",
          severity: "violation",
          periodStart: "2026-04-01",
          detail: { date: "2026-04-05", outsideSeconds: 1 },
        },
      ]);
    const adjacent = {
        ...raw().holidayWork,
        windows: [
          { start: 9 * HOUR, end: 10 * HOUR },
          { start: 10 * HOUR, end: 12 * HOUR },
        ],
      },
      days = [day({ holidayIntervals: [{ start: 9 * HOUR, end: 12 * HOUR }] })];
    expect(
      evaluateAgreementConditions({
        ...base(),
        conditions: validateAgreementConditions({ ...raw(), holidayWork: adjacent }),
        days,
      }),
    ).toEqual([]);
    adjacent.windows[1]!.start++;
    expect(
      evaluateAgreementConditions({
        ...base(),
        conditions: validateAgreementConditions({ ...raw(), holidayWork: adjacent }),
        days,
      })[0],
    ).toMatchObject({ code: "holiday_time_outside_agreement", detail: { outsideSeconds: 1 } });
  });
  it("夜跨ぎ許可は当日の0時側/24時側を明示して両方を評価する", () => {
    const conditions = validateAgreementConditions({
      ...raw(),
      holidayWork: {
        ...raw().holidayWork,
        windows: [
          { start: 22 * HOUR, end: 86400 },
          { start: 0, end: 2 * HOUR },
        ],
      },
    });
    expect(
      evaluateAgreementConditions({
        ...base(),
        conditions,
        days: [
          day({
            holidayIntervals: [
              { start: 0, end: HOUR },
              { start: 23 * HOUR, end: 86400 },
            ],
          }),
        ],
      }),
    ).toEqual([]);
  });
  it("不正な実績、重複日、月外実績と未定義の評価フラグを拒否する", () => {
    const invalid: unknown[] = [
      null,
      { ...base(), days: null },
      { ...base(), employeeId: "bad" },
      { ...base(), periodStart: "2026-02-30" },
      { ...base(), useSpecialDaily: "true" },
      { ...base(), days: [day(), day()] },
      ...[
        { date: "2026-03-31" },
        { date: "2026-05-01" },
        { date: "2026-04-31" },
        { overtimeSeconds: -1 },
        { overtimeSeconds: 0.5 },
        { overtimeSeconds: NaN },
        { overtimeSeconds: 86401 },
        { holidayIntervals: null },
        { holidayIntervals: [{ start: 5, end: 5 }] },
        { holidayIntervals: [{ start: 86400, end: 86401 }] },
      ].map((change) => Object.assign({}, base(), { days: [Object.assign({}, day(), change)] })),
    ];
    for (const input of invalid)
      expect(() => Reflect.apply(evaluateAgreementConditions, null, [input])).toThrow(/invalid agreement conditions/);
  });
  it("入力配列を変更せず、日付や実区間の入力順に結果を依存させない", () => {
    const input = {
        ...base(),
        days: [
          day({ date: "2026-04-12", overtimeSeconds: 2 * HOUR + 1 }),
          day({
            date: "2026-04-05",
            holidayIntervals: [
              { start: 11 * HOUR, end: 12 * HOUR + 1 },
              { start: 9 * HOUR, end: 10 * HOUR },
            ],
          }),
        ],
      },
      before = JSON.stringify(input);
    const first = evaluateAgreementConditions(input),
      second = evaluateAgreementConditions({
        ...input,
        days: input.days
          .toReversed()
          .map((d) => Object.assign({}, d, { holidayIntervals: d.holidayIntervals.toReversed() })),
      });
    expect(first).toEqual(second);
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe("flex has monthly extension limits while holiday and employee coverage remain applicable", () => {
  it("skips daily statutory extension for flex but rejects an employee outside the recorded agreement", () => {
    const input = base();
    const conditions = { ...input.conditions, generalDailyOvertimeSeconds: 0 };
    expect(
      evaluateAgreementConditions({
        ...input,
        conditions,
        dailyOvertimeApplicable: false,
        periodOvertimeSeconds: 3600,
        days: [{ date: "2026-04-01", overtimeSeconds: 0, holidayIntervals: [] }],
      }),
    ).toEqual([]);
    expect(
      evaluateAgreementConditions({
        ...input,
        conditions: { ...conditions, employeeIds: [other] },
        dailyOvertimeApplicable: false,
        periodOvertimeSeconds: 3600,
        days: [{ date: "2026-04-01", overtimeSeconds: 0, holidayIntervals: [] }],
      }),
    ).toEqual([expect.objectContaining({ code: "agreement_employee_not_covered" })]);
  });
});
