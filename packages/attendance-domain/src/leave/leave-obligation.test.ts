import { createJpRules } from "@kumibase/jp";
import { describe, expect, it } from "vitest";

import { LeaveDays, LeaveGrantId, LeaveGrantSource, LeaveOrigin, LeaveUnit, LeaveUsageId } from "../shared/values.ts";
import { d, employeeId, t, tenantId, uuid } from "../test-helpers.ts";
import { LeaveObligation } from "./leave-obligation.ts";
import { LeaveGrant, LeaveUsage } from "./leave.ts";
const tid = tenantId(),
  emp = employeeId(),
  rules = createJpRules({ sme: false, specialMeasureWorkplace: false }).annualLeave;
const grant = (days = 10) =>
  LeaveGrant.grant({
    id: LeaveGrantId.of(uuid()),
    tenantId: tid,
    employeeId: emp,
    date: d("2026-10-01"),
    days: LeaveDays.of(days),
    expiresOn: d("2028-10-01"),
    source: LeaveGrantSource.of("manual"),
    attendance: null,
    createdAt: t(1),
  });
const take = (date: string, unit = "day", tenant = tid) =>
  LeaveUsage.take({
    id: LeaveUsageId.of(uuid()),
    tenantId: tenant,
    employeeId: emp,
    date: d(date),
    unit: LeaveUnit.of(unit),
    hours: null,
    origin: LeaveOrigin.of("planned"),
    requestId: null,
    createdAt: t(2),
  });
const assess = (g: LeaveGrant, usages: LeaveUsage[], date = "2027-01-01") =>
  LeaveObligation.assess({
    grant: g,
    statutoryGrantDays: g.days.value,
    grants: [g],
    usages,
    hoursPerDay: 8,
    unitHours: 1,
    rules,
    on: d(date),
  });
describe("有給の取得確保義務", () => {
  it("会社上乗せ後の付与日数でなく法定付与日数を使って対象を判定する", () => {
    const g = grant(10);
    const result = LeaveObligation.assess({
      grant: g,
      grants: [g],
      usages: [],
      hoursPerDay: 8,
      unitHours: 1,
      rules,
      on: d("2027-01-01"),
      statutoryGrantDays: 7,
    });
    expect(result.status).toBe("not_applicable");
    expect(result.requiredDays).toBe(0);
  });
  it("半日を数え、未来・取消済みを除外し、期限の翌日から未達とする", () => {
    const g = grant(),
      cancelled = take("2026-11-03");
    cancelled.cancel(t(3));
    const u = [take("2026-11-01"), take("2026-11-02", "half"), cancelled, take("2027-04-01")];
    const result = assess(g, u);
    expect([result.requiredDays, result.takenDays, result.remainingDays, result.status, result.deadline.value]).toEqual(
      [5, 1.5, 3.5, "upcoming", "2027-09-30"],
    );
    expect(assess(g, u, "2027-09-30").status).toBe("upcoming");
    expect(assess(g, u, "2027-10-01").status).toBe("overdue");
  });
  it("取得済みなら達成、付与が下限未満なら対象外", () => {
    expect(
      assess(
        grant(),
        Array.from({ length: 5 }, (_, i) => take(`2026-11-0${i + 1}`)),
      ).status,
    ).toBe("satisfied");
    expect(assess(grant(7), []).status).toBe("not_applicable");
  });
  it("他社の同一従業員IDや、評価対象の付与が欠けている台帳を拒否する", () => {
    const g = grant();
    expect(() => assess(g, [take("2026-11-01", "day", tenantId())])).toThrow(/leave_subject_mismatch/);
    expect(() =>
      LeaveObligation.assess({
        grant: g,
        statutoryGrantDays: 10,
        grants: [],
        usages: [],
        hoursPerDay: 8,
        unitHours: 1,
        rules,
        on: d("2027-01-01"),
      }),
    ).toThrow(/obligation_grant_missing/);
  });
});
