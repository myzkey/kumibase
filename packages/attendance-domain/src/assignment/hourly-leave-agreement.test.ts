import { describe, it, expect } from "vitest";

import { HourlyLeaveAgreement } from "./hourly-leave-agreement.ts";
describe("時間単位年休の協定", () => {
  it("新規協定の取得単位を必須にし、旧JSONの単位未確認はnullとして復元する", () => {
    const old = { reference: "旧協定", yearStartMonthDay: "04-01", hoursPerDay: 8 };
    expect(HourlyLeaveAgreement.parse(JSON.stringify(old)).unitHours).toBeNull();
    expect(() => Reflect.apply(HourlyLeaveAgreement.of.bind(HourlyLeaveAgreement), null, [old])).toThrow(
      /hourly_leave_unit_hours/,
    );
    const current = HourlyLeaveAgreement.of({ ...old, unitHours: 2 });
    expect(current.unitHours).toBe(2);
    expect(HourlyLeaveAgreement.parse(JSON.stringify(current)).unitHours).toBe(2);
    expect(() => HourlyLeaveAgreement.of({ ...old, unitHours: 0 })).toThrow(/hourly_leave_unit_hours/);
  });
  it("協定参照・年起算日・換算時間を明示し、復元後も保持する", () => {
    const value = { unitHours: 1, reference: "2026年4月1日労使協定 第3条", yearStartMonthDay: "04-01", hoursPerDay: 8 };
    const agreement = HourlyLeaveAgreement.of(value);
    expect(HourlyLeaveAgreement.parse(JSON.stringify(agreement)).value).toEqual(value);
    expect(Object.isFrozen(agreement.value)).toBe(true);
  });
  it("存在しない毎年の月日・端数やゼロの換算・根拠欠落を拒否する", () => {
    const value = { unitHours: 1, reference: "協定", yearStartMonthDay: "04-01", hoursPerDay: 8 };
    expect(() => HourlyLeaveAgreement.of({ ...value, yearStartMonthDay: "02-29" })).toThrow(
      /invalid_hourly_leave_year_start/,
    );
    expect(() => HourlyLeaveAgreement.of({ ...value, hoursPerDay: 7.5 })).toThrow(/hourly_leave_hours_per_day/);
    expect(() => HourlyLeaveAgreement.of({ ...value, hoursPerDay: 0 })).toThrow(/hourly_leave_hours_per_day/);
    expect(() => HourlyLeaveAgreement.of({ ...value, reference: "" })).toThrow(/hourly_leave_agreement_reference/);
  });
});
