import {
  AggregateRoot,
  AuditAction,
  AuditData,
  AuditSubject,
  type CalendarDate,
  type EmployeeId,
  ForbiddenError,
  type TenantId,
  type Timestamp,
  type UserId,
  ValidationError,
  Version,
} from "@kumibase/platform-domain";

import {
  ATTENDANCE_LIMITS,
  type ApprovalSteps,
  type AttendanceRequestId,
  type Comment,
  Decision,
  type LeaveHours,
  type LeaveUnit,
  type PunchEventId,
  type PunchKind,
  type Reason,
  RequestStatus,
  RequestType,
} from "../shared/values.ts";

/**
 * 打刻の修正の1件。
 * - target あり・at あり: その打刻の時刻(と種類)を直す
 * - target あり・at なし: その打刻を取り消す
 * - target なし・at あり: 打刻漏れを追加する
 */
export type PunchCorrectionItem = {
  readonly target: PunchEventId | null;
  readonly kind: PunchKind;
  readonly at: Timestamp | null;
};

/** 申請の内容(値オブジェクト)。種類ごとに持つ項目が決まっている */
export class RequestPayload {
  private constructor(
    readonly type: RequestType,
    /** 対象の勤務日 */
    readonly date: CalendarDate,
    readonly corrections: readonly PunchCorrectionItem[],
    readonly leave: { readonly unit: LeaveUnit; readonly hours: LeaveHours | null } | null,
  ) {}

  static punchCorrection(date: CalendarDate, items: readonly PunchCorrectionItem[]): RequestPayload {
    if (items.length === 0) throw new ValidationError("corrections_required");
    if (items.length > ATTENDANCE_LIMITS.correctionsPerRequest.max) throw new ValidationError("too_many_corrections");
    const targets = new Set<string>();
    for (const i of items) {
      if (i.target === null && i.at === null) throw new ValidationError("invalid_correction");
      if (i.target) {
        if (targets.has(i.target.value)) throw new ValidationError("duplicate_correction_target");
        targets.add(i.target.value);
      }
    }
    return new RequestPayload(RequestType.of("punch_correction"), date, [...items], null);
  }

  /** 有給の取得。時間単位(hours)のときだけ時間数を持つ */
  static leave(date: CalendarDate, unit: LeaveUnit, hours: LeaveHours | null): RequestPayload {
    if ((unit.value === "hours") !== (hours !== null)) throw new ValidationError("invalid_leave_hours");
    return new RequestPayload(RequestType.of("leave"), date, [], { unit, hours });
  }

  /** 休憩の自動控除の取消し(本人の申立て) */
  static breakWaiver(date: CalendarDate): RequestPayload {
    return new RequestPayload(RequestType.of("break_waiver"), date, [], null);
  }
}

/** 承認・却下の記録 */
export type RequestDecision = {
  readonly step: number;
  readonly decidedBy: UserId;
  readonly decision: Decision;
  readonly comment: Comment | null;
  readonly decidedAt: Timestamp;
};

export type AttendanceRequestProps = {
  id: AttendanceRequestId;
  tenantId: TenantId;
  /** 対象の従業員 */
  employeeId: EmployeeId;
  /** 申請したユーザー(本人。代理申請なら代理のユーザー) */
  requestedBy: UserId;
  payload: RequestPayload;
  reason: Reason | null;
  /** 承認の段数。申請の時点で決め、途中で変えない */
  requiredSteps: ApprovalSteps;
  status: RequestStatus;
  decisions: readonly RequestDecision[];
  version: Version;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/**
 * 申請(打刻の修正・有給の取得・休憩の自動控除の取消し)。多段承認。
 * 不変条件:
 * - 承認待ちのときだけ、承認・却下・取下げができる
 * - 段は1つずつ進み、最後の段が承認すれば承認済み、どの段でも却下すれば却下
 * - 申請した人は承認できない。同じ人が2つの段を承認できない
 * - 取り下げられるのは申請した人だけ
 * 承認者がその申請を承認できる立場か(部署・ロール)は、アプリケーション層の認可で確かめる。
 */
export class AttendanceRequest extends AggregateRoot {
  private constructor(private props: AttendanceRequestProps) {
    super();
  }

  static submit(input: {
    id: AttendanceRequestId;
    tenantId: TenantId;
    employeeId: EmployeeId;
    requestedBy: UserId;
    payload: RequestPayload;
    reason: Reason | null;
    requiredSteps: ApprovalSteps;
    now: Timestamp;
  }): AttendanceRequest {
    const { now, ...rest } = input;
    const r = new AttendanceRequest({
      ...rest,
      status: RequestStatus.of("pending"),
      decisions: [],
      version: Version.initial(),
      createdAt: now,
      updatedAt: now,
    });
    r.event("request.submit", now, {
      type: input.payload.type.value,
      date: input.payload.date.value,
      steps: input.requiredSteps.value,
    });
    return r;
  }

  /** 永続化された状態から作り直す。状態と承認の記録の整合を確かめる */
  static reconstitute(props: AttendanceRequestProps): AttendanceRequest {
    const ds = props.decisions;
    const steps = props.requiredSteps.value;
    const approvesOk = ds.every((d, i) => d.step === i + 1);
    const allApproved = ds.every((d) => d.decision.value === "approve");
    const status = props.status.value;
    const rejectedOk =
      ds.length > 0 &&
      ds.at(-1)!.decision.value === "reject" &&
      ds.slice(0, -1).every((d) => d.decision.value === "approve");
    const shapeOk =
      status === "approved"
        ? allApproved && ds.length === steps
        : status === "rejected"
          ? rejectedOk
          : allApproved && ds.length < steps; // pending・withdrawn
    const actorsOk =
      !ds.some((d) => d.decidedBy.equals(props.requestedBy)) &&
      new Set(ds.map((d) => d.decidedBy.value)).size === ds.length;
    const timesOk =
      props.updatedAt.value >= props.createdAt.value &&
      ds.every(
        (d, i) =>
          d.decidedAt.value >= (ds[i - 1]?.decidedAt.value ?? props.createdAt.value) &&
          d.decidedAt.value <= props.updatedAt.value,
      );
    const ok = approvesOk && ds.length <= steps && shapeOk && actorsOk && timesOk;
    if (!ok) throw new ValidationError("invalid_request_state");
    return new AttendanceRequest(props);
  }

  approve(input: { by: UserId; comment: Comment | null; now: Timestamp }): void {
    this.decide(Decision.of("approve"), input);
    if (this.props.decisions.length === this.props.requiredSteps.value) {
      this.props = { ...this.props, status: RequestStatus.of("approved") };
      this.event("request.approve", input.now, { type: this.props.payload.type.value });
    }
  }

  reject(input: { by: UserId; comment: Comment | null; now: Timestamp }): void {
    this.decide(Decision.of("reject"), input);
    this.props = { ...this.props, status: RequestStatus.of("rejected") };
    this.event("request.reject", input.now, { type: this.props.payload.type.value });
  }

  withdraw(input: { by: UserId; now: Timestamp }): void {
    this.requirePending();
    if (!input.by.equals(this.props.requestedBy)) throw new ForbiddenError("not_requester");
    this.props = { ...this.props, status: RequestStatus.of("withdrawn"), updatedAt: input.now };
    this.event("request.withdraw", input.now, {});
  }

  /** いま判断を待っている段(1 始まり)。承認待ちでなければ null */
  get currentStep(): number | null {
    return this.props.status.value === "pending" ? this.props.decisions.length + 1 : null;
  }

  get isApproved(): boolean {
    return this.props.status.value === "approved";
  }

  private decide(decision: Decision, input: { by: UserId; comment: Comment | null; now: Timestamp }): void {
    this.requirePending();
    if (input.by.equals(this.props.requestedBy)) throw new ForbiddenError("self_approval");
    if (this.props.decisions.some((d) => d.decidedBy.equals(input.by))) throw new ForbiddenError("duplicate_approver");
    const step = this.props.decisions.length + 1;
    this.props = {
      ...this.props,
      decisions: [
        ...this.props.decisions,
        { step, decidedBy: input.by, decision, comment: input.comment, decidedAt: input.now },
      ],
      updatedAt: input.now,
    };
    this.event("request.decide", input.now, { step, decision: decision.value });
  }

  private requirePending(): void {
    if (this.props.status.value !== "pending") throw new ValidationError("request_not_pending");
  }

  private event(action: string, now: Timestamp, data: Record<string, unknown>): void {
    this.record({
      type: AuditAction.of(action),
      subject: AuditSubject.ref("request", this.props.id),
      occurredAt: now,
      data: AuditData.of({ employeeId: this.props.employeeId.value, ...data }),
    });
  }

  get id(): AttendanceRequestId {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get employeeId(): EmployeeId {
    return this.props.employeeId;
  }
  get requestedBy(): UserId {
    return this.props.requestedBy;
  }
  get payload(): RequestPayload {
    return this.props.payload;
  }
  get reason(): Reason | null {
    return this.props.reason;
  }
  get requiredSteps(): ApprovalSteps {
    return this.props.requiredSteps;
  }
  get status(): RequestStatus {
    return this.props.status;
  }
  get decisions(): readonly RequestDecision[] {
    return this.props.decisions;
  }
  get version(): Version {
    return this.props.version;
  }
  get createdAt(): Timestamp {
    return this.props.createdAt;
  }
  get updatedAt(): Timestamp {
    return this.props.updatedAt;
  }
}

export interface AttendanceRequestRepository {
  findById(tenantId: TenantId, id: AttendanceRequestId): Promise<AttendanceRequest | null>;
  listByEmployee(tenantId: TenantId, employeeId: EmployeeId): Promise<AttendanceRequest[]>;
  listPending(tenantId: TenantId): Promise<AttendanceRequest[]>;
  add(request: AttendanceRequest): void;
  /** 読み込んだ版のときだけ更新する(同時の承認は一方が競合になる) */
  update(request: AttendanceRequest): void;
}
