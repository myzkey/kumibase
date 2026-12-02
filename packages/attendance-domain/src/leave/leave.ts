import {
  type AnnualLeaveRuleProvider,
  computeLedger,
  type Grant,
  type LedgerResult,
  type Usage,
} from "@kumibase/attendance-leave";
import {
  AggregateRoot,
  AuditAction,
  AuditData,
  AuditSubject,
  type CalendarDate,
  type EmployeeId,
  type TenantId,
  type Timestamp,
  ValidationError,
} from "@kumibase/platform-domain";

import type {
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

export type LeaveGrantProps = {
  id: LeaveGrantId;
  tenantId: TenantId;
  employeeId: EmployeeId;
  /** 付与日(基準日) */
  date: CalendarDate;
  days: LeaveDays;
  /** この日から使えない(時効。労基法115条で2年) */
  expiresOn: CalendarDate;
  source: LeaveGrantSource;
  /** 付与の判定に使った出勤率(参考値。手入力の付与では無いこともある) */
  attendance: AttendanceRatio | null;
  createdAt: Timestamp;
};

/** 有給休暇の付与(追記のみ)。誤りは取り消さず、管理者の手入力の付与で調整する */
export class LeaveGrant extends AggregateRoot {
  private constructor(private readonly props: LeaveGrantProps) {
    super();
  }

  static grant(props: LeaveGrantProps): LeaveGrant {
    LeaveGrant.validate(props);
    const g = new LeaveGrant(props);
    g.record({
      type: AuditAction.of("leave.grant"),
      subject: AuditSubject.ref("employee", props.employeeId),
      occurredAt: props.createdAt,
      data: AuditData.of({
        grantId: props.id.value,
        date: props.date.value,
        days: props.days.value,
        expiresOn: props.expiresOn.value,
        source: props.source.value,
      }),
    });
    return g;
  }

  static reconstitute(props: LeaveGrantProps): LeaveGrant {
    LeaveGrant.validate(props);
    return new LeaveGrant(props);
  }

  private static validate(props: LeaveGrantProps): void {
    if (!props.expiresOn.isAfter(props.date)) throw new ValidationError("leave_expires_before_grant");
  }

  toEngine(): Grant {
    return {
      id: this.props.id.value,
      date: this.props.date.value,
      days: this.props.days.value,
      expiresOn: this.props.expiresOn.value,
    };
  }

  get id(): LeaveGrantId {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get employeeId(): EmployeeId {
    return this.props.employeeId;
  }
  get date(): CalendarDate {
    return this.props.date;
  }
  get days(): LeaveDays {
    return this.props.days;
  }
  get expiresOn(): CalendarDate {
    return this.props.expiresOn;
  }
  get source(): LeaveGrantSource {
    return this.props.source;
  }
  get attendance(): AttendanceRatio | null {
    return this.props.attendance;
  }
  get createdAt(): Timestamp {
    return this.props.createdAt;
  }
}

export type LeaveUsageProps = {
  id: LeaveUsageId;
  tenantId: TenantId;
  employeeId: EmployeeId;
  date: CalendarDate;
  unit: LeaveUnit;
  /** 時間単位のときだけ */
  hours: LeaveHours | null;
  origin: LeaveOrigin;
  /** 本人の申請による取得のときの申請 */
  requestId: AttendanceRequestId | null;
  cancelledAt: Timestamp | null;
  createdAt: Timestamp;
};

/**
 * 有給休暇の取得。
 * 不変条件: 時間単位のときだけ時間数を持つ。本人の申請による取得(request)は、承認された申請を持つ。
 * 残日数が足りるか・時間単位の年の上限は、台帳(LeaveBalance)で確かめる。
 */
export class LeaveUsage extends AggregateRoot {
  private constructor(private props: LeaveUsageProps) {
    super();
  }

  static take(input: Omit<LeaveUsageProps, "cancelledAt">): LeaveUsage {
    const props = { ...input, cancelledAt: null };
    LeaveUsage.validate(props);
    const u = new LeaveUsage(props);
    u.event("leave.take", input.createdAt, {
      usageId: input.id.value,
      date: input.date.value,
      unit: input.unit.value,
      hours: input.hours?.value ?? null,
      origin: input.origin.value,
    });
    return u;
  }

  static reconstitute(props: LeaveUsageProps): LeaveUsage {
    LeaveUsage.validate(props);
    return new LeaveUsage(props);
  }

  private static validate(p: LeaveUsageProps): void {
    if ((p.unit.value === "hours") !== (p.hours !== null)) throw new ValidationError("invalid_leave_hours");
    if ((p.origin.value === "request") !== (p.requestId !== null)) throw new ValidationError("invalid_leave_origin");
  }

  /** 取り消す(取得しなかったことにする)。一度だけ */
  cancel(now: Timestamp): void {
    if (this.props.cancelledAt !== null) throw new ValidationError("leave_already_cancelled");
    this.props = { ...this.props, cancelledAt: now };
    this.event("leave.cancel", now, { usageId: this.props.id.value, date: this.props.date.value });
  }

  get isActive(): boolean {
    return this.props.cancelledAt === null;
  }

  toEngine(): Usage {
    const u: Usage = {
      id: this.props.id.value,
      date: this.props.date.value,
      unit: this.props.unit.value,
      origin: this.props.origin.value,
    };
    if (this.props.hours) u.hours = this.props.hours.value;
    return u;
  }

  private event(action: string, now: Timestamp, data: Record<string, unknown>): void {
    this.record({
      type: AuditAction.of(action),
      subject: AuditSubject.ref("employee", this.props.employeeId),
      occurredAt: now,
      data: AuditData.of(data),
    });
  }

  get id(): LeaveUsageId {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get employeeId(): EmployeeId {
    return this.props.employeeId;
  }
  get date(): CalendarDate {
    return this.props.date;
  }
  get unit(): LeaveUnit {
    return this.props.unit;
  }
  get hours(): LeaveHours | null {
    return this.props.hours;
  }
  get origin(): LeaveOrigin {
    return this.props.origin;
  }
  get requestId(): AttendanceRequestId | null {
    return this.props.requestId;
  }
  get cancelledAt(): Timestamp | null {
    return this.props.cancelledAt;
  }
  get createdAt(): Timestamp {
    return this.props.createdAt;
  }
}

/**
 * 有給休暇の台帳(ドメインサービス)。1人の付与と取得から、残日数と充当を計算する。
 * 計算そのものは attendance-leave の純関数に任せ、ここでは集約との変換と、他人のデータの混入の防止をする。
 */
export const LeaveBalance = {
  compute(input: {
    employeeId: EmployeeId;
    grants: readonly LeaveGrant[];
    usages: readonly LeaveUsage[];
    /** 1日分の時間数(所定労働時間の1時間未満を切り上げたもの。労基則24条の4) */
    hoursPerDay: number;
    unitHours: number | null;
    unitHoursHistory?: readonly { effectiveFrom: string; unitHours: number | null }[];
    rules: AnnualLeaveRuleProvider;
    asOf?: string;
    hoursPerDayHistory?: readonly { effectiveFrom: string; hoursPerDay: number }[];
    yearStarts?: readonly string[];
  }): LedgerResult {
    const all = [...input.grants, ...input.usages];
    const tenant = all[0]?.tenantId;
    if (all.some((x) => tenant && !x.tenantId.equals(tenant))) throw new ValidationError("leave_tenant_mismatch");
    if (
      new Set(input.grants.map((g) => g.id.value)).size !== input.grants.length ||
      new Set(input.usages.map((u) => u.id.value)).size !== input.usages.length
    )
      throw new ValidationError("duplicate_leave_record");
    for (const x of [...input.grants, ...input.usages])
      if (!x.employeeId.equals(input.employeeId)) throw new ValidationError("leave_employee_mismatch");
    const grants = input.grants.map((g) => g.toEngine());
    return computeLedger({
      grants,
      usages: input.usages.filter((u) => u.isActive).map((u) => u.toEngine()),
      hoursPerDay: input.hoursPerDay,
      unitHours: input.unitHours,
      ...(input.unitHoursHistory === undefined ? {} : { unitHoursHistory: input.unitHoursHistory }),
      yearStarts: input.yearStarts ?? grants.map((g) => g.date),
      rules: input.rules,
      ...(input.asOf === undefined ? {} : { asOf: input.asOf }),
      ...(input.hoursPerDayHistory === undefined ? {} : { hoursPerDayHistory: input.hoursPerDayHistory }),
    });
  },
};

export interface LeaveGrantRepository {
  listByEmployee(tenantId: TenantId, employeeId: EmployeeId): Promise<LeaveGrant[]>;
  /** 1人・1付与日に1件。重なれば commit が競合になる(自動付与の二重実行を防ぐ) */
  add(grant: LeaveGrant): void;
}

export interface LeaveUsageRepository {
  listByEmployee(tenantId: TenantId, employeeId: EmployeeId): Promise<LeaveUsage[]>;
  findById(tenantId: TenantId, id: LeaveUsageId): Promise<LeaveUsage | null>;
  add(usage: LeaveUsage): void;
  /** 取消しを保存する。未取消しのときだけ成功する */
  saveCancellation(usage: LeaveUsage): void;
}
