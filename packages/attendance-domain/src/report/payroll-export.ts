import { toMinutesCeil } from "@kumibase/datetime";
import {
  ConflictError,
  ValidationError,
  type Employee,
  type EmployeeCode,
  type EmployeeId,
  type PersonName,
} from "@kumibase/platform-domain";

import type { AttendanceTotals, ClosingPeriod, ClosingSnapshot } from "../closing/closing-period.ts";
import type { FlexClosingSummary } from "../closing/flex-closing-summary.ts";
import type { WorkDuration } from "../shared/values.ts";

/** 原本は秒のまま保持し、出力時にだけ端数を切り上げる。 */
export class ExportMinutes {
  private constructor(readonly value: number) {}
  static fromSeconds(seconds: WorkDuration): ExportMinutes {
    return new ExportMinutes(toMinutesCeil(seconds.seconds));
  }
}
export const PAYROLL_TIME_COLUMNS = [
  "workedSeconds",
  "statutorySeconds",
  "withinScheduledSeconds",
  "extraWithinStatutorySeconds",
  "overtimeSeconds",
  "overtimeOver60hSeconds",
  "lateNightSeconds",
  "legalHolidaySeconds",
  "paidLeaveSeconds",
] as const;
export class PayrollExportRow {
  private constructor(
    readonly employeeId: EmployeeId,
    readonly employeeCode: EmployeeCode,
    readonly employeeName: PersonName,
    readonly totals: AttendanceTotals,
    readonly flex: FlexClosingSummary | null,
  ) {}
  static of(employee: Employee, snapshot: ClosingSnapshot): PayrollExportRow {
    if (!employee.id.equals(snapshot.employeeId)) throw new ValidationError("payroll_employee_mismatch");
    return new PayrollExportRow(employee.id, employee.code, employee.name, snapshot.totals, snapshot.flex);
  }
  minutes(key: (typeof PAYROLL_TIME_COLUMNS)[number]): ExportMinutes {
    return ExportMinutes.fromSeconds(this.totals.get(key));
  }
}
/** 同じ会社・事業場・月度・締め連番の写しだけから作る。CSV のエスケープなどは出力アダプタの担当。 */
export class PayrollExport {
  private constructor(readonly rows: readonly PayrollExportRow[]) {}
  static fromClosedPeriod(
    period: ClosingPeriod,
    snapshots: readonly ClosingSnapshot[],
    employees: readonly Employee[],
  ): PayrollExport {
    if (!period.isClosed) throw new ConflictError("period_not_closed");
    const ids = new Set<string>(),
      people = new Map<string, Employee>();
    for (const employee of employees) {
      if (!employee.tenantId.equals(period.tenantId) || people.has(employee.id.value))
        throw new ValidationError("payroll_employee_mismatch");
      people.set(employee.id.value, employee);
    }
    const rows = snapshots.map((snapshot) => {
      if (!snapshot.closingPeriodId.equals(period.id) || snapshot.closingSeq !== period.closedSeq)
        throw new ValidationError("payroll_closing_mismatch");
      if (ids.has(snapshot.employeeId.value)) throw new ValidationError("duplicate_payroll_employee");
      ids.add(snapshot.employeeId.value);
      const employee = people.get(snapshot.employeeId.value);
      if (!employee) throw new ValidationError("payroll_employee_missing");
      return PayrollExportRow.of(employee, snapshot);
    });
    if (people.size !== ids.size) throw new ValidationError("payroll_snapshot_missing");
    return new PayrollExport(
      Object.freeze(rows.toSorted((a, b) => a.employeeCode.value.localeCompare(b.employeeCode.value))),
    );
  }
}
