import { CalendarDate, EmployeeId, TenantId, Timestamp, UserId } from "@kumibase/platform-domain";
import { describe, it, expect } from "vitest";

import { AbsenceRecord, AbsenceRecordId } from "./absence.ts";
const d = (value: string) => CalendarDate.of(value);
const base = () => ({
  id: AbsenceRecordId.of(crypto.randomUUID()),
  employeeId: EmployeeId.of(crypto.randomUUID()),
  tenantId: TenantId.of(crypto.randomUUID()),
  start: d("2026-12-01"),
  end: d("2026-12-02"),
  unit: "day" as const,
  secondsPerDay: null,
  reviewedBy: UserId.of(crypto.randomUUID()),
  reviewedAt: Timestamp.of(100),
  policy: {
    kind: "childcare",
    attendanceTreatment: "deemed" as const,
    paid: false,
    reference: "労基法39条10項・確認済み会社規則",
    effectiveFrom: d("2025-04-01"),
    effectiveTo: null,
  },
});
describe("非年休の休暇休業台帳", () => {
  it("無給とみなし出勤を独立させ、年休残高を消費しない記録とする", () => {
    const r = AbsenceRecord.record(base());
    expect(r.policy.paid).toBe(false);
    expect(r.attendanceEffectOn(d("2026-12-01"))).toBe("deemed");
    expect(r.attendanceEffectOn(d("2026-12-03"))).toBeNull();
    r.cancel(Timestamp.of(101));
    expect(r.attendanceEffectOn(d("2026-12-01"))).toBeNull();
    expect(() => r.cancel(Timestamp.of(102))).toThrow(/already_cancelled/);
  });
  it("時間単位を全日欠勤へ丸めず、適用期間・単位・取消順を検証", () => {
    const r = AbsenceRecord.record({ ...base(), unit: "hours", secondsPerDay: 3600 });
    expect(r.attendanceEffectOn(d("2026-12-01"))).toBeNull();
    expect(() => AbsenceRecord.record({ ...base(), unit: "hours", secondsPerDay: 1800 })).toThrow(
      /invalid_absence_hours/,
    );
    expect(() => AbsenceRecord.record({ ...base(), start: d("2024-01-01") })).toThrow(/policy_outside/);
    expect(() => r.cancel(Timestamp.of(99))).toThrow(/cancellation_before/);
  });
});
