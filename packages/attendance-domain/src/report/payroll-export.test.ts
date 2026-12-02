import { describe, expect, it } from "vitest";

import { ClosingPeriod } from "../closing/closing-period.ts";
import { ClosingPeriodId, Reason } from "../shared/values.ts";
import { t, userId, uuid } from "../test-helpers.ts";
import { PayrollExport } from "./payroll-export.ts";
import { fixture } from "./test-helpers.ts";
const data = () => {
  const f = fixture(),
    p = ClosingPeriod.open({
      id: ClosingPeriodId.of(uuid()),
      tenantId: f.employee.tenantId,
      workplaceId: f.workplace.id,
      month: f.month,
    });
  p.close({ by: userId(), now: t(2) });
  return { ...f, p, snapshot: f.book.snapshot(p) };
};
describe("給与向けの区分別時間の出力", () => {
  it("[LL-1.2] 出力だけ分に切り上げ、原本と締めの写しの61秒を維持する", () => {
    const { p, snapshot, employee } = data();
    const row = PayrollExport.fromClosedPeriod(p, [snapshot], [employee]).rows[0]!;
    expect(row.minutes("workedSeconds").value).toBe(2);
    expect(row.totals.get("workedSeconds").seconds).toBe(61);
    expect(snapshot.totals.get("workedSeconds").seconds).toBe(61);
    expect(row.minutes("overtimeSeconds").value).toBe(0);
  });
  it("締め解除中・古い締め連番・別の締めの写しを拒否する", () => {
    const f = data();
    f.p.reopen({ by: userId(), reason: Reason.of("修正"), now: t(3) });
    expect(() => PayrollExport.fromClosedPeriod(f.p, [f.snapshot], [f.employee])).toThrow(/period_not_closed/);
    f.p.close({ by: userId(), now: t(4) });
    expect(() => PayrollExport.fromClosedPeriod(f.p, [f.snapshot], [f.employee])).toThrow(/payroll_closing_mismatch/);
    expect(() => PayrollExport.fromClosedPeriod(f.p, [data().snapshot], [f.employee])).toThrow(
      /payroll_closing_mismatch/,
    );
  });
  it("対象従業員の欠落・重複と他社のデータの混入を拒否する", () => {
    const f = data();
    expect(() => PayrollExport.fromClosedPeriod(f.p, [f.snapshot], [])).toThrow(/payroll_employee_missing/);
    expect(() => PayrollExport.fromClosedPeriod(f.p, [f.snapshot, f.snapshot], [f.employee])).toThrow(
      /duplicate_payroll_employee/,
    );
    expect(() => PayrollExport.fromClosedPeriod(f.p, [f.snapshot], [data().employee])).toThrow(
      /payroll_employee_mismatch/,
    );
  });
});
