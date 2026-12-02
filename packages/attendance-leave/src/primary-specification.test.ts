import { createJpRules } from "@kumibase/jp";
import { describe, expect, it } from "vitest";

import { attendanceRate, grantDaysFor, scheduleGrants } from "./grant.ts";
import { balanceOn, computeLedger, mandatoryLeaveStatus, type Usage } from "./ledger.ts";

const rules = createJpRules({ sme: true, specialMeasureWorkplace: false }).annualLeave;
const grant = { id: "first", date: "2026-01-01", days: 1, expiresOn: "2028-01-01" };
const base = {
  grants: [grant],
  usages: [] as Usage[],
  hoursPerDay: 8,
  unitHours: 1,
  yearStarts: ["2026-01-01"],
  rules,
};

describe("一次資料に基づく年休の予定と実績", () => {
  it("民法143条: 2023〜24年の全雇入れ日で6か月後の月末満了を別の暦計算から求める", () => {
    for (
      let epoch = Date.parse("2023-01-01T00:00:00Z");
      epoch < Date.parse("2025-01-01T00:00:00Z");
      epoch += 86400000
    ) {
      const hired = new Date(epoch);
      const monthEnd = new Date(Date.UTC(hired.getUTCFullYear(), hired.getUTCMonth() + 7, 0));
      const expected =
        hired.getUTCDate() <= monthEnd.getUTCDate()
          ? new Date(Date.UTC(hired.getUTCFullYear(), hired.getUTCMonth() + 6, hired.getUTCDate()))
          : new Date(Date.UTC(hired.getUTCFullYear(), hired.getUTCMonth() + 7, 1));
      const result = scheduleGrants({
        hireDate: hired.toISOString().slice(0, 10),
        method: { kind: "hire_date" },
        grantClass: "full",
        rules,
        until: "2026-12-31",
      });
      expect(result[0]!.date).toBe(expected.toISOString().slice(0, 10));
      expect(result[0]!.days).toBe(10);
    }
  });
  it("8割の等号を許容し、除外日・みなし出勤・全日除外を混同しない", () => {
    const workdays = Array.from({ length: 10 }, (_, index) => `2026-01-${String(index + 1).padStart(2, "0")}`);
    const reference = {
      requirement: { numerator: 8, denominator: 10 },
      workdays,
      attended: new Set(workdays.slice(0, 7)),
      deemedAttended: new Set([workdays[7]!]),
    };
    expect(attendanceRate(reference)).toMatchObject({ attended: 8, workdays: 10, meetsRequirement: true });
    expect(attendanceRate({ ...reference, deemedAttended: new Set() }).meetsRequirement).toBe(false);
    expect(attendanceRate({ ...reference, excluded: new Set(workdays) })).toMatchObject({
      rate: null,
      meetsRequirement: null,
    });
  });
  it("付与回次の不正値を黙って未定義の日数にしない", () => {
    for (const index of [-1, 0.1, NaN, Infinity])
      expect(() => grantDaysFor(rules, grant.date, "full", index)).toThrow(RangeError);
    expect(grantDaysFor(rules, grant.date, "full", 100)).toBe(20);
  });
  it("失敗した取得は残高と時間年休上限のどちらも消費しない", () => {
    const usages: Usage[] = [
      { id: "a", date: "2026-01-02", unit: "hours", hours: 9 },
      { id: "b", date: "2026-01-03", unit: "hours", hours: 8 },
      { id: "c", date: "2026-01-05", unit: "hours", hours: 24 },
      { id: "d", date: "2026-01-06", unit: "hours", hours: 9 },
      { id: "e", date: "2026-01-07", unit: "hours", hours: 8 },
    ];
    const result = computeLedger({
      ...base,
      grants: [grant, { id: "next", date: "2026-01-04", days: 10, expiresOn: "2028-01-04" }],
      usages,
    });
    expect(result.errors).toEqual([
      { code: "insufficient_balance", usageId: "a" },
      { code: "hourly_cap_exceeded", usageId: "d" },
    ]);
    expect(result.allocations.map((entry) => entry.usageId)).toEqual(["b", "c", "e"]);
    expect(balanceOn(result, "2026-01-07")).toEqual({ days: 6, hours: 0 });
  });
  it("時間残を所定変更日に比例換算し、過去と未来予約を別々に再現する", () => {
    const result = computeLedger({
      ...base,
      grants: [{ ...grant, days: 2 }],
      hoursPerDay: 7,
      hoursPerDayHistory: [
        { effectiveFrom: "2026-01-01", hoursPerDay: 7 },
        { effectiveFrom: "2026-04-01", hoursPerDay: 8 },
      ],
      asOf: "2026-03-31",
      usages: [
        { id: "old", date: "2026-02-01", unit: "hours", hours: 4 },
        { id: "reserved", date: "2026-05-01", unit: "half" },
      ],
    });
    expect(balanceOn(result, "2026-03-31")).toEqual({ days: 1, hours: 3 });
    expect(balanceOn(result, "2026-04-01")).toEqual({ days: 1, hours: 4 });
    expect(balanceOn(result, "2026-05-01")).toEqual({ days: 0.5, hours: 4 });
    expect(result.allocations.map((entry) => entry.usageId)).toEqual(["old"]);
    expect(result.reservations[0]!.usageId).toBe("reserved");
    expect(result.conversionAdjustments[0]).toMatchObject({ beforeHours: 3, afterHours: 4 });
  });
  it("年5日の判定は実績の日・半日だけを数え、時間年休と未来予約を含めない", () => {
    const result = mandatoryLeaveStatus({
      grant: { ...grant, days: 10 },
      statutoryGrantDays: 10,
      rules,
      asOf: "2026-06-30",
      usages: [
        { id: "day", date: "2026-01-02", unit: "day" },
        { id: "half", date: "2026-01-03", unit: "half" },
        { id: "hours", date: "2026-01-04", unit: "hours", hours: 8 },
        { id: "future", date: "2026-07-01", unit: "day" },
      ],
    });
    expect(result).toMatchObject({ applies: true, takenDays: 1.5, remainingDays: 3.5 });
  });
});
