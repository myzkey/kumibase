import {
  AggregateRoot,
  AuditAction,
  AuditData,
  AuditSubject,
  type CalendarDate,
  ConflictError,
  type EmployeeId,
  requireText,
  requireUuid,
  StringValue,
  type TenantId,
  type Timestamp,
  type UserId,
  ValidationError,
} from "@kumibase/platform-domain";

export class AbsenceRecordId extends StringValue {
  declare private readonly brand: "AbsenceRecordId";
  static of(raw: string): AbsenceRecordId {
    return new AbsenceRecordId(requireUuid(raw, "absence_record_id"));
  }
}
export type AttendanceTreatment = "deemed" | "exclude" | "ordinary_absence";
/** A jurisdiction/organisation rule is injected; paid leave and deemed attendance are independent. */
export type AbsencePolicy = {
  readonly kind: string;
  readonly contractTreatment?: "unchanged" | "exclude" | "credit" | null;
  readonly attendanceTreatment: AttendanceTreatment;
  readonly paid: boolean;
  readonly reference: string;
  readonly effectiveFrom: CalendarDate;
  readonly effectiveTo: CalendarDate | null;
};
export type AbsenceRecordProps = {
  id: AbsenceRecordId;
  tenantId: TenantId;
  employeeId: EmployeeId;
  start: CalendarDate;
  end: CalendarDate;
  unit: "day" | "hours";
  secondsPerDay: number | null;
  policy: AbsencePolicy;
  reviewedBy: UserId;
  reviewedAt: Timestamp;
  cancelledAt: Timestamp | null;
};
/** Non-annual-leave records never debit an annual leave grant. Confirmation is not a waiver of statutory rights. */
export class AbsenceRecord extends AggregateRoot {
  private constructor(private props: AbsenceRecordProps) {
    super();
  }
  static record(input: Omit<AbsenceRecordProps, "cancelledAt">): AbsenceRecord {
    const r = AbsenceRecord.reconstitute({ ...input, cancelledAt: null });
    r.event("absence.record", input.reviewedAt);
    return r;
  }
  static reconstitute(input: AbsenceRecordProps): AbsenceRecord {
    if (
      input.policy.contractTreatment != null &&
      !["unchanged", "exclude", "credit"].includes(input.policy.contractTreatment)
    )
      throw new ValidationError("invalid_work_protection");
    if (input.end.isBefore(input.start)) throw new ValidationError("invalid_absence_period");
    if (
      input.start.isBefore(input.policy.effectiveFrom) ||
      (input.policy.effectiveTo && input.end.isAfter(input.policy.effectiveTo))
    )
      throw new ValidationError("absence_policy_outside_period");
    const kind = requireText(input.policy.kind, "absence_kind", 60),
      reference = requireText(input.policy.reference, "absence_policy_reference", 1000);
    if (!["deemed", "exclude", "ordinary_absence"].includes(input.policy.attendanceTreatment))
      throw new ValidationError("invalid_absence_attendance_treatment");
    if (typeof input.policy.paid !== "boolean") throw new ValidationError("invalid_absence_paid");
    if (input.unit !== "day" && input.unit !== "hours") throw new ValidationError("invalid_absence_unit");
    if (input.unit === "day" && input.secondsPerDay !== null) throw new ValidationError("invalid_absence_hours");
    if (
      input.unit === "hours" &&
      (!Number.isInteger(input.secondsPerDay) ||
        input.secondsPerDay! < 3600 ||
        input.secondsPerDay! > 86400 ||
        input.secondsPerDay! % 3600 !== 0)
    )
      throw new ValidationError("invalid_absence_hours");
    if (input.cancelledAt && input.cancelledAt.value < input.reviewedAt.value)
      throw new ValidationError("absence_cancellation_before_record");
    return new AbsenceRecord({ ...input, policy: Object.freeze({ ...input.policy, kind, reference }) });
  }
  cancel(at: Timestamp): void {
    if (this.props.cancelledAt) throw new ConflictError("absence_already_cancelled");
    if (at.value < this.props.reviewedAt.value) throw new ValidationError("absence_cancellation_before_record");
    this.props = { ...this.props, cancelledAt: at };
    this.event("absence.cancel", at);
  }
  private event(action: string, at: Timestamp): void {
    this.record({
      type: AuditAction.of(action),
      subject: AuditSubject.ref("employee", this.props.employeeId),
      occurredAt: at,
      data: AuditData.of({
        absenceId: this.props.id.value,
        kind: this.props.policy.kind,
        start: this.props.start.value,
        end: this.props.end.value,
      }),
    });
  }
  get id() {
    return this.props.id;
  }
  get tenantId() {
    return this.props.tenantId;
  }
  get employeeId() {
    return this.props.employeeId;
  }
  get start() {
    return this.props.start;
  }
  get end() {
    return this.props.end;
  }
  get unit() {
    return this.props.unit;
  }
  get secondsPerDay() {
    return this.props.secondsPerDay;
  }
  get policy() {
    return this.props.policy;
  }
  get reviewedBy() {
    return this.props.reviewedBy;
  }
  get reviewedAt() {
    return this.props.reviewedAt;
  }
  get cancelledAt() {
    return this.props.cancelledAt;
  }
  get isActive() {
    return this.props.cancelledAt === null;
  }
  covers(date: CalendarDate): boolean {
    return this.isActive && !date.isBefore(this.start) && !date.isAfter(this.end);
  }
  /** Full-day attendance effects only; partial days need the daily presence record and are not rounded to an absence day. */
  attendanceEffectOn(date: CalendarDate): AttendanceTreatment | null {
    return this.unit === "day" && this.covers(date) ? this.policy.attendanceTreatment : null;
  }
}
export interface AbsenceRepository {
  listByEmployee(tenantId: TenantId, employeeId: EmployeeId): Promise<AbsenceRecord[]>;
  add(record: AbsenceRecord): void;
  saveCancellation(record: AbsenceRecord): void;
}
