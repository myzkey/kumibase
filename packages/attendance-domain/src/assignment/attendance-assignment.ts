import {
  AggregateRoot,
  AuditAction,
  AuditData,
  AuditSubject,
  type CalendarDate,
  EffectiveHistory,
  type EmployeeId,
  type TenantId,
  type Timestamp,
  ValidationError,
  Version,
} from "@kumibase/platform-domain";

import { correctFutureHistory } from "../shared/future-history.ts";
import type { FutureSettingCorrection } from "../shared/future-setting-correction.ts";
import type { LeaveGrantClass, LeaveGrantMethod, WeeklyWorkdays, WorkSystemId } from "../shared/values.ts";
import type { HourlyLeaveAgreement } from "./hourly-leave-agreement.ts";

/** ある時点の、勤怠に固有の雇用条件(値オブジェクト) */
export class AttendanceTerms {
  private constructor(
    readonly workSystemId: WorkSystemId,
    readonly leaveGrantClass: LeaveGrantClass,
    readonly leaveGrantMethod: LeaveGrantMethod,
    readonly weeklyWorkdays: WeeklyWorkdays | null,
    readonly annualWorkdays: number | null = null,
    readonly weeklyContractSeconds: number | null = null,
    readonly hourlyLeaveAgreement: HourlyLeaveAgreement | null = null,
  ) {}

  /**
   * 比例付与の区分(daysN)は、週の所定労働日数が N 日の人のもの(労基則24条の3)。
   * 区分と日数が食い違えば拒否する。週の所定労働時間が30時間以上なら日数が少なくても通常の付与(full)になるので、
   * full の場合は日数を問わない。
   */
  static of(input: {
    workSystemId: WorkSystemId;
    leaveGrantClass: LeaveGrantClass;
    leaveGrantMethod: LeaveGrantMethod;
    weeklyWorkdays: WeeklyWorkdays | null;
    annualWorkdays?: number | null;
    weeklyContractSeconds?: number | null;
    hourlyLeaveAgreement?: HourlyLeaveAgreement | null;
  }): AttendanceTerms {
    const c = input.leaveGrantClass.value;
    const annual = input.annualWorkdays ?? null,
      seconds = input.weeklyContractSeconds ?? null;
    if (annual !== null && (!Number.isInteger(annual) || annual < 1 || annual > 366))
      throw new ValidationError("invalid_annual_workdays");
    if (seconds !== null && (!Number.isSafeInteger(seconds) || seconds < 0 || seconds > 604800))
      throw new ValidationError("invalid_weekly_contract_seconds");
    if (
      c !== "full" &&
      input.weeklyWorkdays?.value !== Number(c.slice(4)) &&
      !(input.weeklyWorkdays === null && annual !== null)
    )
      throw new ValidationError("leave_grant_class_mismatch");
    return new AttendanceTerms(
      input.workSystemId,
      input.leaveGrantClass,
      input.leaveGrantMethod,
      input.weeklyWorkdays,
      annual,
      seconds,
      input.hourlyLeaveAgreement ?? null,
    );
  }
}

export type AttendanceAssignmentProps = {
  employeeId: EmployeeId;
  tenantId: TenantId;
  history: EffectiveHistory<AttendanceTerms>;
  version: Version;
  updatedAt: Timestamp;
};

/**
 * 勤怠の割り当て(従業員ごとに1つ)。適用する勤務制度と、有給の付与の区分・付与日の決め方を版で持つ。
 * 共通基盤の雇用条件(EmploymentHistory)の勤怠版。
 */
export class AttendanceAssignment extends AggregateRoot {
  private constructor(private props: AttendanceAssignmentProps) {
    super();
  }

  static start(input: {
    employeeId: EmployeeId;
    tenantId: TenantId;
    effectiveFrom: CalendarDate;
    terms: AttendanceTerms;
    now: Timestamp;
  }): AttendanceAssignment {
    const a = new AttendanceAssignment({
      employeeId: input.employeeId,
      tenantId: input.tenantId,
      history: EffectiveHistory.start(input.effectiveFrom, input.terms),
      version: Version.initial(),
      updatedAt: input.now,
    });
    a.changed(input.effectiveFrom, input.terms, input.now);
    return a;
  }

  static reconstitute(props: AttendanceAssignmentProps): AttendanceAssignment {
    return new AttendanceAssignment(props);
  }

  change(effectiveFrom: CalendarDate, terms: AttendanceTerms, now: Timestamp): void {
    this.props = { ...this.props, history: this.props.history.append(effectiveFrom, terms), updatedAt: now };
    this.changed(effectiveFrom, terms, now);
  }

  /** Correct a not-yet-effective version without changing the repository's original evidence. */
  replaceFuture(target: CalendarDate, value: AttendanceTerms, today: CalendarDate, now: Timestamp): void {
    this.props = {
      ...this.props,
      history: correctFutureHistory(this.props.history, target, today, value),
      updatedAt: now,
    };
    this.record({
      type: AuditAction.of("attendance_assignment.replace_future"),
      subject: AuditSubject.ref("employee", this.props.employeeId),
      occurredAt: now,
      data: AuditData.of({ effectiveFrom: target.value }),
    });
  }
  cancelFuture(target: CalendarDate, today: CalendarDate, now: Timestamp): void {
    this.props = {
      ...this.props,
      history: correctFutureHistory(this.props.history, target, today, null),
      updatedAt: now,
    };
    this.record({
      type: AuditAction.of("attendance_assignment.cancel_future"),
      subject: AuditSubject.ref("employee", this.props.employeeId),
      occurredAt: now,
      data: AuditData.of({ effectiveFrom: target.value }),
    });
  }

  termsOn(date: CalendarDate): AttendanceTerms | null {
    return this.props.history.on(date);
  }

  private changed(effectiveFrom: CalendarDate, terms: AttendanceTerms, now: Timestamp): void {
    this.record({
      type: AuditAction.of("attendance_assignment.change"),
      subject: AuditSubject.ref("employee", this.props.employeeId),
      occurredAt: now,
      data: AuditData.of({
        effectiveFrom: effectiveFrom.value,
        workSystemId: terms.workSystemId.value,
        leaveGrantClass: terms.leaveGrantClass.value,
      }),
    });
  }

  get employeeId(): EmployeeId {
    return this.props.employeeId;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get history(): EffectiveHistory<AttendanceTerms> {
    return this.props.history;
  }
  get version(): Version {
    return this.props.version;
  }
  get updatedAt(): Timestamp {
    return this.props.updatedAt;
  }
}

export interface AttendanceAssignmentRepository {
  findByEmployee(tenantId: TenantId, employeeId: EmployeeId): Promise<AttendanceAssignment | null>;
  add(assignment: AttendanceAssignment): void;
  update(assignment: AttendanceAssignment): void;
  correctFuture(assignment: AttendanceAssignment, target: CalendarDate, meta: FutureSettingCorrection): void;
}
