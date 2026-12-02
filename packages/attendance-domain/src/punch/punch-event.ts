import type { Punch } from "@kumibase/attendance-engine";
import {
  AggregateRoot,
  AuditAction,
  AuditData,
  AuditSubject,
  type EmployeeId,
  type TenantId,
  type Timestamp,
  ValidationError,
} from "@kumibase/platform-domain";

import {
  ATTENDANCE_LIMITS,
  type AttendanceRequestId,
  type GeoPoint,
  type IpAddress,
  type PunchEventId,
  type PunchKind,
  PunchSource,
  type UserAgent,
} from "../shared/values.ts";

/** 打刻した端末の証跡 */
export type PunchEvidence = {
  readonly ip: IpAddress | null;
  readonly userAgent: UserAgent | null;
  readonly location: GeoPoint | null;
};

export type PunchEventProps = {
  id: PunchEventId;
  tenantId: TenantId;
  employeeId: EmployeeId;
  kind: PunchKind;
  /** 打刻の時刻(勤務の事実の時刻) */
  occurredAt: Timestamp;
  /** 記録した時刻(サーバーの時刻) */
  recordedAt: Timestamp;
  source: PunchSource;
  /** 置き換える打刻(修正・取消しのとき) */
  supersedesId: PunchEventId | null;
  /** 取消しの行か(supersedesId の打刻を無かったことにする) */
  voided: boolean;
  /** 修正・取消しの根拠になった、承認済みの申請 */
  requestId: AttendanceRequestId | null;
  evidence: PunchEvidence;
};

const NO_EVIDENCE: PunchEvidence = { ip: null, userAgent: null, location: null };

/**
 * 打刻(追記のみ。要件 3.3)。打刻の生データを秒まで残し、行を書き換えない。
 * - 本人の打刻: web・mobile・api。未来の時刻は打てない(端末の時計のずれだけ許す)
 * - 修正: 承認された修正申請に基づき、置き換えの行を追加する(source = correction)
 * - 取消し: 承認された申請に基づき、取消しの行を追加する(voided)
 * 有効な打刻の解決は PunchLog が行う。
 */
export class PunchEvent extends AggregateRoot {
  private constructor(private readonly props: PunchEventProps) {
    super();
  }

  static record(input: {
    id: PunchEventId;
    tenantId: TenantId;
    employeeId: EmployeeId;
    kind: PunchKind;
    occurredAt: Timestamp;
    recordedAt: Timestamp;
    source: PunchSource;
    evidence?: PunchEvidence;
  }): PunchEvent {
    if (input.source.value === "correction") throw new ValidationError("correction_requires_request");
    if (input.occurredAt.value > input.recordedAt.value + ATTENDANCE_LIMITS.punchClockSkewSeconds)
      throw new ValidationError("punch_in_future");
    const e = new PunchEvent({
      ...input,
      supersedesId: null,
      voided: false,
      requestId: null,
      evidence: input.evidence ?? NO_EVIDENCE,
    });
    e.event("punch.record", input.recordedAt);
    return e;
  }

  /** 承認された申請に基づく打刻の追加・置き換え。target が null なら打刻漏れの追加 */
  static correct(input: {
    id: PunchEventId;
    target: PunchEvent | null;
    tenantId: TenantId;
    employeeId: EmployeeId;
    kind: PunchKind;
    occurredAt: Timestamp;
    recordedAt: Timestamp;
    requestId: AttendanceRequestId;
  }): PunchEvent {
    if (input.target) PunchEvent.requireTargetOf(input.target, input.employeeId);
    if (input.occurredAt.value > input.recordedAt.value + ATTENDANCE_LIMITS.punchClockSkewSeconds)
      throw new ValidationError("punch_in_future");
    const e = new PunchEvent({
      id: input.id,
      tenantId: input.tenantId,
      employeeId: input.employeeId,
      kind: input.kind,
      occurredAt: input.occurredAt,
      recordedAt: input.recordedAt,
      source: PunchSource.of("correction"),
      supersedesId: input.target?.id ?? null,
      voided: false,
      requestId: input.requestId,
      evidence: NO_EVIDENCE,
    });
    e.event("punch.correct", input.recordedAt);
    return e;
  }

  /** 承認された申請に基づく取消し */
  static void(input: {
    id: PunchEventId;
    target: PunchEvent;
    recordedAt: Timestamp;
    requestId: AttendanceRequestId;
  }): PunchEvent {
    PunchEvent.requireTargetOf(input.target, input.target.employeeId);
    const t = input.target;
    const e = new PunchEvent({
      id: input.id,
      tenantId: t.tenantId,
      employeeId: t.employeeId,
      kind: t.kind,
      occurredAt: t.occurredAt,
      recordedAt: input.recordedAt,
      source: PunchSource.of("correction"),
      supersedesId: t.id,
      voided: true,
      requestId: input.requestId,
      evidence: NO_EVIDENCE,
    });
    e.event("punch.void", input.recordedAt);
    return e;
  }

  /** 永続化された行から作り直す。行の組み合わせの不変条件を確かめる */
  static reconstitute(props: PunchEventProps): PunchEvent {
    const correction = props.source.value === "correction";
    if (correction !== (props.requestId !== null)) throw new ValidationError("invalid_punch_event");
    if (props.voided && props.supersedesId === null) throw new ValidationError("invalid_punch_event");
    if (!correction && props.supersedesId !== null) throw new ValidationError("invalid_punch_event");
    return new PunchEvent(props);
  }

  private static requireTargetOf(target: PunchEvent, employeeId: EmployeeId): void {
    if (!target.employeeId.equals(employeeId)) throw new ValidationError("punch_employee_mismatch");
    if (target.voided) throw new ValidationError("punch_target_is_void");
  }

  /** 集計エンジンに渡す形 */
  toEngine(): Punch {
    return { at: this.props.occurredAt.value, kind: this.props.kind.value };
  }

  private event(action: string, now: Timestamp): void {
    this.record({
      type: AuditAction.of(action),
      subject: AuditSubject.ref("employee", this.props.employeeId),
      occurredAt: now,
      data: AuditData.of({
        punchId: this.props.id.value,
        kind: this.props.kind.value,
        at: this.props.occurredAt.value,
        source: this.props.source.value,
        supersedes: this.props.supersedesId?.value ?? null,
        requestId: this.props.requestId?.value ?? null,
      }),
    });
  }

  get id(): PunchEventId {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get employeeId(): EmployeeId {
    return this.props.employeeId;
  }
  get kind(): PunchKind {
    return this.props.kind;
  }
  get occurredAt(): Timestamp {
    return this.props.occurredAt;
  }
  get recordedAt(): Timestamp {
    return this.props.recordedAt;
  }
  get source(): PunchSource {
    return this.props.source;
  }
  get supersedesId(): PunchEventId | null {
    return this.props.supersedesId;
  }
  get voided(): boolean {
    return this.props.voided;
  }
  get requestId(): AttendanceRequestId | null {
    return this.props.requestId;
  }
  get evidence(): PunchEvidence {
    return this.props.evidence;
  }
}

/**
 * 1人の打刻の記録(ドメインサービス)。追記された行から、いま有効な打刻を解決する。
 * - 置き換えられた打刻・取消しの行は有効でない
 * - 1つの打刻を置き換えられるのは1回だけ(2つの修正が同じ打刻を指せば、データの誤りとして拒否する)
 */
export class PunchLog {
  private readonly byId: ReadonlyMap<string, PunchEvent>;
  private readonly supersededIds: ReadonlySet<string>;

  private constructor(
    readonly employeeId: EmployeeId,
    private readonly events: readonly PunchEvent[],
  ) {
    const byId = new Map<string, PunchEvent>();
    const superseded = new Set<string>();
    for (const e of events) {
      if (!e.employeeId.equals(employeeId)) throw new ValidationError("punch_employee_mismatch");
      byId.set(e.id.value, e);
    }
    for (const e of events) {
      const s = e.supersedesId?.value;
      if (s === undefined) continue;
      if (superseded.has(s)) throw new ValidationError("punch_superseded_twice");
      superseded.add(s);
    }
    this.byId = byId;
    this.supersededIds = superseded;
  }

  static of(employeeId: EmployeeId, events: readonly PunchEvent[]): PunchLog {
    return new PunchLog(employeeId, events);
  }

  /** いま有効な打刻を、時刻の順に */
  current(): PunchEvent[] {
    return this.events
      .filter((e) => !e.voided && !this.supersededIds.has(e.id.value))
      .toSorted((a, b) => a.occurredAt.value - b.occurredAt.value || a.recordedAt.value - b.recordedAt.value);
  }

  /** 修正・取消しの対象にできるか(有効な打刻か)を確かめ、その打刻を返す */
  requireCurrent(id: PunchEventId): PunchEvent {
    const e = this.byId.get(id.value);
    if (!e || e.voided || this.supersededIds.has(id.value)) throw new ValidationError("punch_not_current");
    return e;
  }

  toEngine(): Punch[] {
    return this.current().map((e) => e.toEngine());
  }
}

export interface PunchEventRepository {
  findById(tenantId: TenantId, employeeId: EmployeeId, id: PunchEventId): Promise<PunchEvent | null>;
  /** 期間に打刻された行と、それを置き換えた行(週の判定と日またぎのため、呼び出し側が期間を広げて渡す) */
  listByEmployee(tenantId: TenantId, employeeId: EmployeeId, from: Timestamp, to: Timestamp): Promise<PunchEvent[]>;
  /** 追記する。置き換えの対象がすでに置き換えられていれば commit が競合になる */
  add(event: PunchEvent): void;
}
