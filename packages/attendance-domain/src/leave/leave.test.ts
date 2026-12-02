import { createJpRules } from "@kumibase/jp";
import { ValidationError } from "@kumibase/platform-domain";
import { describe, expect, it } from "vitest";

import {
  AttendanceRatio,
  AttendanceRequestId,
  LeaveDays,
  LeaveGrantId,
  LeaveGrantSource,
  LeaveHours,
  LeaveOrigin,
  LeaveUnit,
  LeaveUsageId,
} from "../shared/values.ts";
import { d, employeeId, t, tenantId, uuid } from "../test-helpers.ts";
import { LeaveBalance, LeaveGrant, LeaveUsage } from "./leave.ts";

const tid = tenantId();
const rules = createJpRules({ sme: false, specialMeasureWorkplace: false }).annualLeave;

const grant = (emp = employeeId(), days = 10) =>
  LeaveGrant.grant({
    id: LeaveGrantId.of(uuid()),
    tenantId: tid,
    employeeId: emp,
    date: d("2026-10-01"),
    days: LeaveDays.of(days),
    expiresOn: d("2028-10-01"),
    source: LeaveGrantSource.of("statutory"),
    attendance: AttendanceRatio.of(120, 122),
    createdAt: t(1),
  });

const take = (emp = employeeId(), unit = "day", hours: number | null = null, origin = "planned") =>
  LeaveUsage.take({
    id: LeaveUsageId.of(uuid()),
    tenantId: tid,
    employeeId: emp,
    date: d("2026-11-02"),
    unit: LeaveUnit.of(unit),
    hours: hours === null ? null : LeaveHours.of(hours),
    origin: LeaveOrigin.of(origin),
    requestId: origin === "request" ? AttendanceRequestId.of(uuid()) : null,
    createdAt: t(2),
  });

describe("有給休暇", () => {
  it("付与: 時効の日は付与日より後", () => {
    expect(grant().toEngine().days).toBe(10);
    expect(() =>
      LeaveGrant.grant({
        id: LeaveGrantId.of(uuid()),
        tenantId: tid,
        employeeId: employeeId(),
        date: d("2026-10-01"),
        days: LeaveDays.of(10),
        expiresOn: d("2026-10-01"),
        source: LeaveGrantSource.of("manual"),
        attendance: null,
        createdAt: t(1),
      }),
    ).toThrow(ValidationError);
  });

  it("取得: 時間単位だけが時間数を持ち、本人の申請による取得は申請を持つ", () => {
    expect(take(employeeId(), "hours", 2).toEngine()).toMatchObject({ unit: "hours", hours: 2 });
    expect(() => take(employeeId(), "hours", null)).toThrow(ValidationError);
    expect(() => take(employeeId(), "half", 4)).toThrow(ValidationError);
    expect(take(employeeId(), "day", null, "request").requestId).not.toBeNull();
    expect(() =>
      LeaveUsage.take({
        id: LeaveUsageId.of(uuid()),
        tenantId: tid,
        employeeId: employeeId(),
        date: d("2026-11-02"),
        unit: LeaveUnit.of("day"),
        hours: null,
        origin: LeaveOrigin.of("request"),
        requestId: null,
        createdAt: t(2),
      }),
    ).toThrow(ValidationError);
  });

  it("取り消した取得は台帳に数えず、取消しは一度だけ", () => {
    const emp = employeeId();
    const g = grant(emp);
    const kept = take(emp);
    const cancelled = take(emp, "half");
    cancelled.cancel(t(3));
    expect(() => cancelled.cancel(t(4))).toThrow(ValidationError);
    const ledger = LeaveBalance.compute({
      employeeId: emp,
      grants: [g],
      usages: [kept, cancelled],
      hoursPerDay: 8,
      unitHours: 1,
      rules,
    });
    expect(ledger.balances[0]?.days).toBe(9);
    expect(ledger.errors).toEqual([]);
  });

  it("他の人の付与・取得が混じっていれば台帳を作らない", () => {
    const emp = employeeId();
    expect(() =>
      LeaveBalance.compute({ employeeId: emp, grants: [grant()], usages: [], hoursPerDay: 8, unitHours: 1, rules }),
    ).toThrow(ValidationError);
  });
});
