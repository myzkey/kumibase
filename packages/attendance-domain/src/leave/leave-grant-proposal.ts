import { scheduleGrants, type AnnualLeaveRuleProvider, type ScheduledGrant } from "@kumibase/attendance-leave";
import {
  AggregateRoot,
  AuditAction,
  AuditData,
  AuditSubject,
  CalendarDate,
  ConflictError,
  ForbiddenError,
  requireUuid,
  StringValue,
  ValidationError,
  Version,
  type EmployeeId,
  type TenantId,
  type Timestamp,
  type UserId,
} from "@kumibase/platform-domain";

import {
  type AttendanceRatio,
  LeaveDays,
  type LeaveGrantId,
  LeaveGrantSource,
  RequestStatus,
  type LeaveGrantClass,
  type LeaveGrantMethod,
  type Reason,
} from "../shared/values.ts";
import { LeaveGrant } from "./leave.ts";

export class LeaveGrantProposalId extends StringValue {
  declare private readonly brand: "LeaveGrantProposalId";
  static of(value: string): LeaveGrantProposalId {
    return new LeaveGrantProposalId(requireUuid(value, "leave_grant_proposal_id"));
  }
}
/** 法域の予定計算を値オブジェクトに変換する。出勤率を満たすことはまだ意味しない。 */
export class LeaveGrantPlan {
  private constructor(
    readonly date: CalendarDate,
    readonly days: LeaveDays,
    readonly expiresOn: CalendarDate,
    readonly assessmentStart: CalendarDate,
    readonly assessmentEnd: CalendarDate,
  ) {}
  static of(value: ScheduledGrant): LeaveGrantPlan {
    const date = CalendarDate.of(value.date),
      expires = CalendarDate.of(value.expiresOn),
      start = CalendarDate.of(value.attendancePeriod.start),
      end = CalendarDate.of(value.attendancePeriod.end);
    if (!expires.isAfter(date) || end.isBefore(start) || !end.isBefore(date))
      throw new ValidationError("invalid_leave_grant_plan");
    return new LeaveGrantPlan(date, LeaveDays.of(value.days), expires, start, end);
  }
  static schedule(input: {
    hireDate: CalendarDate;
    until: CalendarDate;
    method: LeaveGrantMethod;
    grantClass: LeaveGrantClass;
    rules: AnnualLeaveRuleProvider;
  }): LeaveGrantPlan[] {
    return scheduleGrants({
      hireDate: input.hireDate.value,
      until: input.until.value,
      method: input.method.engine,
      grantClass: input.grantClass.value,
      rules: input.rules,
    }).map((value) => LeaveGrantPlan.of(value));
  }
}
/** 出勤率は参考値。算定不能・基準未満でも人の判断で適格とする場合は、理由を必ず残す。 */
export class LeaveEligibilityReview {
  private constructor(
    readonly on: CalendarDate,
    readonly attendance: AttendanceRatio | null,
    readonly eligible: boolean,
    readonly reason: Reason | null,
  ) {}
  static of(input: {
    attendance: AttendanceRatio | null;
    eligible: boolean;
    reason: Reason | null;
    rules: AnnualLeaveRuleProvider;
    on: CalendarDate;
  }): LeaveEligibilityReview {
    const minimum = input.rules.on(input.on.value).minimumAttendanceRate;
    const a = input.attendance;
    const meets = a !== null && a.workdays > 0 && a.attended * minimum.denominator >= a.workdays * minimum.numerator;
    if (input.eligible && !meets && input.reason === null)
      throw new ValidationError("eligibility_review_reason_required");
    return new LeaveEligibilityReview(input.on, a, input.eligible, input.reason);
  }
}
export type LeaveGrantProposalProps = {
  id: LeaveGrantProposalId;
  tenantId: TenantId;
  employeeId: EmployeeId;
  grantId: LeaveGrantId;
  plan: LeaveGrantPlan;
  proposedBy: UserId;
  status: RequestStatus;
  review: LeaveEligibilityReview | null;
  decidedBy: UserId | null;
  decidedAt: Timestamp | null;
  issuedAt: Timestamp | null;
  version: Version;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};
export class LeaveGrantProposal extends AggregateRoot {
  private constructor(private props: LeaveGrantProposalProps) {
    super();
  }
  static propose(
    input: Pick<LeaveGrantProposalProps, "id" | "tenantId" | "employeeId" | "grantId" | "plan" | "proposedBy"> & {
      now: Timestamp;
    },
  ): LeaveGrantProposal {
    const p = new LeaveGrantProposal({
      ...input,
      status: RequestStatus.of("pending"),
      review: null,
      decidedBy: null,
      decidedAt: null,
      issuedAt: null,
      version: Version.initial(),
      createdAt: input.now,
      updatedAt: input.now,
    });
    p.event("leave_proposal.propose", input.now);
    return p;
  }
  static reconstitute(props: LeaveGrantProposalProps): LeaveGrantProposal {
    const pending = props.status.value === "pending",
      approved = props.status.value === "approved";
    if (
      props.status.value === "withdrawn" ||
      (props.review !== null && !props.review.on.equals(props.plan.date)) ||
      pending !== (props.decidedBy === null && props.decidedAt === null && props.review === null) ||
      (!pending && (props.decidedBy === null || props.decidedAt === null || props.review === null)) ||
      (approved && props.review?.eligible !== true) ||
      (props.status.value === "rejected" && props.review?.eligible !== false) ||
      (props.issuedAt !== null && !approved) ||
      props.decidedBy?.equals(props.proposedBy)
    )
      throw new ValidationError("invalid_leave_proposal_state");
    if (
      props.updatedAt.value < props.createdAt.value ||
      (props.decidedAt &&
        (props.decidedAt.value < props.createdAt.value || props.decidedAt.value > props.updatedAt.value)) ||
      (props.issuedAt &&
        (props.issuedAt.value < (props.decidedAt?.value ?? props.createdAt.value) ||
          props.issuedAt.value > props.updatedAt.value))
    )
      throw new ValidationError("invalid_leave_proposal_time");
    return new LeaveGrantProposal({ ...props });
  }
  decide(review: LeaveEligibilityReview, by: UserId, now: Timestamp): void {
    if (this.props.status.value !== "pending") throw new ConflictError("leave_proposal_already_decided");
    if (!review.on.equals(this.props.plan.date)) throw new ValidationError("leave_review_date_mismatch");
    if (by.equals(this.props.proposedBy)) throw new ForbiddenError("self_approval");
    if (now.value < this.props.updatedAt.value) throw new ValidationError("invalid_leave_proposal_time");
    this.props = {
      ...this.props,
      review,
      decidedBy: by,
      decidedAt: now,
      updatedAt: now,
      status: RequestStatus.of(review.eligible ? "approved" : "rejected"),
    };
    this.event(review.eligible ? "leave_proposal.approve" : "leave_proposal.reject", now);
  }
  /** 付与日は業務日付で明示する。将来の予定をその場で残高に入れない。 */
  issue(on: CalendarDate, now: Timestamp): LeaveGrant {
    if (this.props.status.value !== "approved" || !this.props.review)
      throw new ConflictError("leave_proposal_not_approved");
    if (this.props.issuedAt) throw new ConflictError("leave_proposal_already_issued");
    if (on.isBefore(this.props.plan.date)) throw new ConflictError("leave_grant_not_due");
    if (!on.isBefore(this.props.plan.expiresOn)) throw new ConflictError("leave_grant_expired");
    if (now.value < this.props.updatedAt.value) throw new ValidationError("invalid_leave_proposal_time");
    const grant = LeaveGrant.grant({
      id: this.props.grantId,
      tenantId: this.props.tenantId,
      employeeId: this.props.employeeId,
      date: this.props.plan.date,
      days: this.props.plan.days,
      expiresOn: this.props.plan.expiresOn,
      source: LeaveGrantSource.of("proposal"),
      attendance: this.props.review.attendance,
      createdAt: now,
    });
    this.props = { ...this.props, issuedAt: now, updatedAt: now };
    this.event("leave_proposal.issue", now);
    return grant;
  }
  private event(action: string, now: Timestamp): void {
    this.record({
      type: AuditAction.of(action),
      subject: AuditSubject.ref("leave_proposal", this.props.id),
      occurredAt: now,
      data: AuditData.of({
        employeeId: this.props.employeeId.value,
        grantId: this.props.grantId.value,
        date: this.props.plan.date.value,
      }),
    });
  }
  get id(): LeaveGrantProposalId {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get employeeId(): EmployeeId {
    return this.props.employeeId;
  }
  get plan(): LeaveGrantPlan {
    return this.props.plan;
  }
  get state(): Readonly<LeaveGrantProposalProps> {
    return Object.freeze({ ...this.props });
  }
}
export interface LeaveGrantProposalRepository {
  findById(tenantId: TenantId, id: LeaveGrantProposalId): Promise<LeaveGrantProposal | null>;
  listByEmployee(tenantId: TenantId, employeeId: EmployeeId): Promise<LeaveGrantProposal[]>;
  /** 従業員・付与日で一意。発行時は付与と同じ commit に含める。 */
  add(proposal: LeaveGrantProposal): void;
  update(proposal: LeaveGrantProposal): void;
}
