import { anniversaryAfterYears } from "@kumibase/datetime";

import type { Employee } from "../employee/employee.ts";
import { ConflictError, ValidationError } from "../shared/errors.ts";
import { CalendarDate, LIMITS, requireInteger, type EmployeeId, type TenantId } from "../shared/values.ts";

/** 法域から渡された最低保存年数を短縮できない。法令値をドメインに固定しない。 */
export class RetentionYears {
  private constructor(readonly value: number) {}
  static of(value: number): RetentionYears {
    return new RetentionYears(requireInteger(value, "retention_years", 1, LIMITS.retentionYears.max));
  }
}
export const RETAINED_RECORD_KINDS = ["worker_register", "attendance", "requests", "leave"] as const;
export type RetainedRecordKind = (typeof RETAINED_RECORD_KINDS)[number];
export class RecordRetentionPolicy {
  private constructor(readonly years: RetentionYears) {}
  static of(years: RetentionYears, legalMinimum: RetentionYears): RecordRetentionPolicy {
    if (years.value < legalMinimum.value) throw new ValidationError("retention_below_minimum");
    return new RecordRetentionPolicy(years);
  }
  /** 起算日の応当日までは保持する。消去可能日はその翌日(初日不算入を含む保守的な扱い)。 */
  erasableOn(origin: CalendarDate): CalendarDate {
    const anniversary = CalendarDate.of(anniversaryAfterYears(origin.value, this.years.value));
    // 応当日がない場合、datetime は満了日(月末)の翌日を返す。さらに1日加えない。
    return anniversary.value.slice(5) === origin.value.slice(5) ? anniversary.plusDays(1) : anniversary;
  }
}
/** 記録ごとの起算日。支払期日が遅ければそちらを優先する。 */
export class RetainedRecord {
  private constructor(
    readonly kind: RetainedRecordKind,
    readonly tenantId: TenantId,
    readonly employeeId: EmployeeId,
    readonly origin: CalendarDate,
  ) {}
  static workerRegister(employee: Employee): RetainedRecord {
    if (!employee.retireDate) throw new ConflictError("employee_not_retired");
    return new RetainedRecord("worker_register", employee.tenantId, employee.id, employee.retireDate);
  }
  static important(
    kind: Exclude<RetainedRecordKind, "worker_register">,
    employee: Employee,
    lastEntry: CalendarDate,
    paymentDue: CalendarDate | null,
  ): RetainedRecord {
    if (!RETAINED_RECORD_KINDS.includes(kind)) throw new ValidationError("invalid_retained_record_kind");
    return new RetainedRecord(
      kind,
      employee.tenantId,
      employee.id,
      paymentDue?.isAfter(lastEntry) ? paymentDue : lastEntry,
    );
  }
  /** 年休権の消滅日ではなく、管理簿の対象期間満了日を起算にする。 */
  static annualLeave(employee: Employee, periodEnd: CalendarDate, paymentDue: CalendarDate | null): RetainedRecord {
    return RetainedRecord.important("leave", employee, periodEnd, paymentDue);
  }
}
/**
 * 退職者の匿名化を実行してよいという判定。行・勤怠・監査記録を削除する計画は作らない。
 * 各区分について最後の対象記録を渡す。対象のない区分も退職日を下限にする。
 * テナント間で共有する認証アカウントは対象にしない。
 */
export class RetirementAnonymization {
  private constructor(
    readonly tenantId: TenantId,
    readonly employeeId: EmployeeId,
    readonly permittedOn: CalendarDate,
  ) {}
  static authorize(input: {
    employee: Employee;
    records: readonly RetainedRecord[];
    policy: RecordRetentionPolicy;
    on: CalendarDate;
    legalHold?: boolean;
  }): RetirementAnonymization {
    if (input.legalHold) throw new ConflictError("retention_legal_hold");
    const retired = input.employee.retireDate;
    if (!retired || retired.isAfter(input.on)) throw new ConflictError("employee_not_retired");
    if (
      new Set(input.records.map((r) => r.kind)).size !== RETAINED_RECORD_KINDS.length ||
      input.records.length !== RETAINED_RECORD_KINDS.length
    )
      throw new ValidationError("retention_inventory_incomplete");
    let permittedOn = input.policy.erasableOn(retired);
    for (const record of input.records) {
      if (!record.tenantId.equals(input.employee.tenantId) || !record.employeeId.equals(input.employee.id))
        throw new ValidationError("retention_subject_mismatch");
      if (record.kind === "worker_register" && !record.origin.equals(retired))
        throw new ValidationError("retention_retirement_mismatch");
      const date = input.policy.erasableOn(record.origin);
      if (date.isAfter(permittedOn)) permittedOn = date;
    }
    if (input.on.isBefore(permittedOn)) throw new ConflictError("retention_not_elapsed");
    return new RetirementAnonymization(input.employee.tenantId, input.employee.id, permittedOn);
  }
  requireSubject(tenantId: TenantId, employeeId: EmployeeId): void {
    if (!this.tenantId.equals(tenantId) || !this.employeeId.equals(employeeId))
      throw new ValidationError("anonymization_subject_mismatch");
  }
}
