import { describe, it, expect } from "vitest";

import { payrollAbsenceFacts } from "./payroll-absence.ts";

const period = { start: "2026-04-01", end: "2026-04-30" };
const row = (changes: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  kind: "childcare",
  start: "2026-03-20",
  end: "2026-05-10",
  unit: "day",
  secondsPerDay: null,
  paid: false,
  attendanceTreatment: "deemed",
  cancelledAt: null,
  ...changes,
});
describe("給与へ渡す確定版の非年休休業", () => {
  it("対象期間へ切り詰め、取消済みと期間外を除き給与側の勤務暦判断を残す", () => {
    const active = row(),
      raw = { absences: [active, row({ cancelledAt: 100 }), row({ start: "2026-05-01", end: "2026-05-03" })] };
    const result = payrollAbsenceFacts(raw, period);
    expect(result).toEqual([
      {
        id: active.id,
        kind: "childcare",
        start: period.start,
        end: period.end,
        unit: "day",
        secondsPerDay: null,
        paid: false,
        attendanceTreatment: "deemed",
      },
    ]);
    expect(active.start).toBe("2026-03-20");
    expect(active.end).toBe("2026-05-10");
    expect(result[0]).not.toHaveProperty("days");
    expect(result[0]).not.toHaveProperty("payableSeconds");
  });
  it("有給の時間休業と勤怠扱いを保持し、入力順の違いでは出力順を変えない", () => {
    const first = row({
        start: "2026-04-01",
        end: "2026-04-01",
        unit: "hours",
        secondsPerDay: 7200,
        paid: true,
        kind: "child_nursing",
      }),
      second = row({ start: "2026-04-10", end: "2026-04-15", attendanceTreatment: "ordinary_absence" });
    const a = payrollAbsenceFacts({ absences: [first, second] }, period),
      b = payrollAbsenceFacts({ absences: [second, first] }, period);
    expect(a).toEqual(b);
    expect(a[0]).toMatchObject({ kind: "child_nursing", unit: "hours", secondsPerDay: 7200, paid: true });
    expect(a[1]!.attendanceTreatment).toBe("ordinary_absence");
  });
  it("legacyの項目未記録は空配列で返すが、nullや不正な配列を未記録へ丸めない", () => {
    expect(payrollAbsenceFacts({}, period)).toEqual([]);
    expect(payrollAbsenceFacts({ absences: [] }, period)).toEqual([]);
    expect(() => payrollAbsenceFacts({ absences: null }, period)).toThrow(/invalid_payroll_absence/);
    expect(() => payrollAbsenceFacts(null, period)).toThrow(/invalid_payroll_absence/);
    expect(() => payrollAbsenceFacts({ absences: [row({ cancelledAt: undefined })] }, period)).toThrow(
      /invalid_payroll_absence/,
    );
  });
  it("重複ID・本人不一致・不正な型や時間数を拒否する", () => {
    const item = row(),
      employeeId = crypto.randomUUID();
    expect(() => payrollAbsenceFacts({ absences: [item, item] }, period)).toThrow(/duplicate_payroll_absence/);
    expect(() =>
      payrollAbsenceFacts(
        { employee: { id: employeeId }, absences: [row({ employeeId: crypto.randomUUID() })] },
        period,
      ),
    ).toThrow(/payroll_absence_employee_mismatch/);
    for (const changes of [
      { paid: "false" },
      { attendanceTreatment: "unknown" },
      { start: "2026-05-01", end: "2026-04-01" },
      { unit: "day", secondsPerDay: 3600 },
      { unit: "hours", secondsPerDay: 0 },
      { unit: "hours", secondsPerDay: 3700 },
      { unit: "hours", secondsPerDay: 90000 },
    ])
      expect(() => payrollAbsenceFacts({ absences: [row(changes)] }, period)).toThrow(/invalid_|absence/);
    expect(() => payrollAbsenceFacts({}, { start: period.end, end: period.start })).toThrow(
      /invalid_payroll_absence_period/,
    );
  });
});
