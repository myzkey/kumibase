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

import type { DaySchedule, ShiftAssignmentId } from "../shared/values.ts";

export type ShiftAssignmentProps = {
  id: ShiftAssignmentId;
  tenantId: TenantId;
  employeeId: EmployeeId;
  date: CalendarDate;
  /** その日の所定の勤務。null は休日 */
  schedule: DaySchedule | null;
  /** 置き換えたシフト。null なら有効 */
  supersededBy: ShiftAssignmentId | null;
  createdAt: Timestamp;
};

/**
 * 1か月単位の変形労働時間制のシフト(1人・1日)。
 * 変形期間の各日の所定は、期間の開始前に特定しておく必要がある(労基法32条の2)。
 * 変更は行を書き換えず、新しいシフトを追加して古いものを「置き換え済み」にする(変更の経緯を残す)。
 */
export class ShiftAssignment extends AggregateRoot {
  private constructor(private props: ShiftAssignmentProps) {
    super();
  }

  static assign(input: Omit<ShiftAssignmentProps, "supersededBy">): ShiftAssignment {
    const s = new ShiftAssignment({ ...input, supersededBy: null });
    s.event("shift.assign", input.createdAt, { date: input.date.value, holiday: input.schedule === null });
    return s;
  }

  static reconstitute(props: ShiftAssignmentProps): ShiftAssignment {
    return new ShiftAssignment(props);
  }

  /** 新しいシフトで置き換える。置き換え済みのシフトは置き換えられない */
  supersede(input: { id: ShiftAssignmentId; schedule: DaySchedule | null; now: Timestamp }): ShiftAssignment {
    if (this.props.supersededBy) throw new ValidationError("shift_already_superseded");
    const next = ShiftAssignment.assign({
      id: input.id,
      tenantId: this.props.tenantId,
      employeeId: this.props.employeeId,
      date: this.props.date,
      schedule: input.schedule,
      createdAt: input.now,
    });
    this.props = { ...this.props, supersededBy: input.id };
    this.event("shift.supersede", input.now, { date: this.props.date.value, supersededBy: input.id.value });
    return next;
  }

  private event(action: string, now: Timestamp, data: Record<string, unknown>): void {
    this.record({
      type: AuditAction.of(action),
      subject: AuditSubject.ref("employee", this.props.employeeId),
      occurredAt: now,
      data: AuditData.of(data),
    });
  }

  get id(): ShiftAssignmentId {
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
  get schedule(): DaySchedule | null {
    return this.props.schedule;
  }
  get supersededBy(): ShiftAssignmentId | null {
    return this.props.supersededBy;
  }
  get isCurrent(): boolean {
    return this.props.supersededBy === null;
  }
  get createdAt(): Timestamp {
    return this.props.createdAt;
  }
}

export interface ShiftAssignmentRepository {
  /** 期間の有効なシフト */
  listCurrent(
    tenantId: TenantId,
    employeeId: EmployeeId,
    from: CalendarDate,
    to: CalendarDate,
  ): Promise<ShiftAssignment[]>;
  findById(tenantId: TenantId, id: ShiftAssignmentId): Promise<ShiftAssignment | null>;
  /** 1人・1日に有効なシフトは1つ。重なれば commit が競合になる */
  add(shift: ShiftAssignment): void;
  /** 置き換え済みにする。有効なときだけ成功する */
  markSuperseded(shift: ShiftAssignment): void;
}
