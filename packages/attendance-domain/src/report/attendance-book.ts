import type { CalculationResult, DayResult, Warning } from "@kumibase/attendance-engine";
import { eachDate } from "@kumibase/datetime";
import {
  AuditData,
  CalendarDate,
  Timestamp,
  ValidationError,
  type Employee,
  type TenantId,
  type EmployeeId,
  type Workplace,
  type WorkplaceId,
} from "@kumibase/platform-domain";

import { AttendanceTotals, type ClosingPeriod, ClosingSnapshot } from "../closing/closing-period.ts";
import { FlexClosingSummary } from "../closing/flex-closing-summary.ts";
import {
  WorkDuration,
  WorkSystemKind,
  type ClosingDay,
  type EngineVersion,
  type PayrollMonth,
} from "../shared/values.ts";

const DAY_KEYS = [
  "workedSeconds",
  "legalHolidaySeconds",
  "lateNightSeconds",
  "recordedBreakSeconds",
  "deductedBreakSeconds",
  "withinScheduledSeconds",
  "extraWithinStatutorySeconds",
  "overtimeSeconds",
] as const;
export class WorkInterval {
  private constructor(
    readonly start: Timestamp,
    readonly end: Timestamp,
  ) {}
  static of(start: Timestamp, end: Timestamp): WorkInterval {
    if (end.value <= start.value) throw new ValidationError("invalid_work_interval");
    return new WorkInterval(start, end);
  }
}
export class AttendanceDay {
  private constructor(
    readonly date: CalendarDate,
    private readonly amounts: Readonly<Record<(typeof DAY_KEYS)[number], WorkDuration>>,
    readonly intervals: readonly WorkInterval[],
  ) {}
  static of(day: DayResult): AttendanceDay {
    const value = (key: (typeof DAY_KEYS)[number]) => WorkDuration.ofSeconds(day[key]);
    const amounts = {
      workedSeconds: value("workedSeconds"),
      legalHolidaySeconds: value("legalHolidaySeconds"),
      lateNightSeconds: value("lateNightSeconds"),
      recordedBreakSeconds: value("recordedBreakSeconds"),
      deductedBreakSeconds: value("deductedBreakSeconds"),
      withinScheduledSeconds: value("withinScheduledSeconds"),
      extraWithinStatutorySeconds: value("extraWithinStatutorySeconds"),
      overtimeSeconds: value("overtimeSeconds"),
    };
    if (
      amounts.legalHolidaySeconds.isGreaterThan(amounts.workedSeconds) ||
      amounts.lateNightSeconds.isGreaterThan(amounts.workedSeconds)
    )
      throw new ValidationError("invalid_attendance_day");
    const intervals = day.workIntervals
      .map((i) => WorkInterval.of(Timestamp.of(i.start), Timestamp.of(i.end)))
      .toSorted((a, b) => a.start.value - b.start.value);
    if (intervals.some((v, i) => i > 0 && v.start.value < intervals[i - 1]!.end.value))
      throw new ValidationError("overlapping_work_intervals");
    return new AttendanceDay(CalendarDate.of(day.date), Object.freeze(amounts), Object.freeze(intervals));
  }
  get(key: (typeof DAY_KEYS)[number]): WorkDuration {
    return this.amounts[key];
  }
}
/** エンジンの警告を捨てず、未退勤などの不完全な勤務があることを出力でも明示する。 */
export class AttendanceWarning {
  private constructor(
    readonly code: Warning["code"],
    readonly date: CalendarDate | null,
    readonly at: Timestamp | null,
    readonly detail: AuditData,
  ) {}
  static of(warning: Warning): AttendanceWarning {
    return new AttendanceWarning(
      warning.code,
      warning.date === undefined ? null : CalendarDate.of(warning.date),
      warning.at === undefined ? null : Timestamp.of(warning.at),
      AuditData.of(warning.detail ?? {}),
    );
  }
}
export class AttendanceBook {
  private constructor(
    readonly tenantId: TenantId,
    readonly employeeId: EmployeeId,
    readonly workplaceId: WorkplaceId,
    readonly month: PayrollMonth,
    readonly start: CalendarDate,
    readonly end: CalendarDate,
    readonly workSystem: WorkSystemKind,
    readonly days: readonly AttendanceDay[],
    readonly totals: AttendanceTotals,
    readonly flex: FlexClosingSummary | null,
    readonly warnings: readonly AttendanceWarning[],
    readonly engineVersion: EngineVersion,
  ) {}
  static capture(input: {
    employee: Employee;
    workplace: Workplace;
    month: PayrollMonth;
    closingDay: ClosingDay;
    calculation: CalculationResult;
    engineVersion: EngineVersion;
  }): AttendanceBook {
    if (!input.employee.tenantId.equals(input.workplace.tenantId))
      throw new ValidationError("attendance_book_tenant_mismatch");
    const result = input.calculation,
      period = input.month.period(input.closingDay),
      days = result.days.map((day) => AttendanceDay.of(day));
    if (
      result.period.start !== period.start.value ||
      result.period.end !== period.end.value ||
      eachDate(period.start.value, period.end.value).join() !== days.map((d) => d.date.value).join()
    )
      throw new ValidationError("attendance_book_period_mismatch");
    const totals = AttendanceTotals.of(result.totals);
    for (const key of ["workedSeconds", "legalHolidaySeconds", "lateNightSeconds"] as const)
      if (days.reduce((sum, d) => sum + d.get(key).seconds, 0) !== totals.get(key).seconds)
        throw new ValidationError("attendance_book_totals_mismatch");
    if ((result.workSystem === "flex") !== (result.flex !== null))
      throw new ValidationError("attendance_book_flex_mismatch");
    const flex = result.flex ? FlexClosingSummary.of(result.flex) : null;
    if (
      flex &&
      (flex.summary.get("actualSeconds").seconds + totals.get("legalHolidaySeconds").seconds !==
        totals.get("workedSeconds").seconds ||
        flex.summary.get("overtimeSeconds").seconds !== totals.get("overtimeSeconds").seconds ||
        flex.summary.get("leaveSeconds").seconds !== totals.get("paidLeaveSeconds").seconds)
    )
      throw new ValidationError("closing_flex_totals_mismatch");
    return new AttendanceBook(
      input.employee.tenantId,
      input.employee.id,
      input.workplace.id,
      input.month,
      period.start,
      period.end,
      WorkSystemKind.of(result.workSystem),
      Object.freeze(days),
      totals,
      flex,
      Object.freeze(result.warnings.map((warning) => AttendanceWarning.of(warning))),
      input.engineVersion,
    );
  }
  snapshot(period: ClosingPeriod): ClosingSnapshot {
    if (
      !period.tenantId.equals(this.tenantId) ||
      !period.workplaceId.equals(this.workplaceId) ||
      !period.month.equals(this.month)
    )
      throw new ValidationError("closing_book_mismatch");
    return ClosingSnapshot.take({
      period,
      employeeId: this.employeeId,
      totals: this.totals,
      flex: this.flex,
      engineVersion: this.engineVersion,
    });
  }
}
