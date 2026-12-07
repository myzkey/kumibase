import type { CalculationResult, PeriodTotals } from "@kumibase/attendance-engine";
import {
  AggregateRoot,
  AuditAction,
  AuditData,
  AuditSubject,
  ConflictError,
  type EmployeeId,
  type TenantId,
  type Timestamp,
  type UserId,
  ValidationError,
  Version,
  type WorkplaceId,
} from "@kumibase/platform-domain";

import {
  ClosingEventKind,
  type ClosingPeriodId,
  type EngineVersion,
  type PayrollMonth,
  type Reason,
  WorkDuration,
} from "../shared/values.ts";
import type { CalculationManifest } from "./calculation-manifest.ts";
import type { FlexClosingSummary } from "./flex-closing-summary.ts";

/** 締めの出来事(追記のみ) */
export type ClosingEvent = {
  /** 1 から始まる連番 */
  readonly seq: number;
  readonly kind: ClosingEventKind;
  readonly by: UserId;
  /** 締めの解除の理由(解除のときは必須) */
  readonly reason: Reason | null;
  readonly at: Timestamp;
};

export type ClosingPeriodProps = {
  id: ClosingPeriodId;
  tenantId: TenantId;
  workplaceId: WorkplaceId;
  month: PayrollMonth;
  events: readonly ClosingEvent[];
  version: Version;
};

/** 1つの月度で繰り返せる締め・解除の回数 */
const MAX_EVENTS = 200;

/**
 * 月度の締め(事業場・月度ごとに1つ)。状態は出来事の列から導く(最後が close なら締め済み)。
 * - 締めた月度の勤怠(打刻・申請の反映・有給の取得)は変えられない(ensureOpen)
 * - 締めた後に直すときは、理由を付けて解除し、直してから締め直す。経緯はすべて残る(要件「締め後の修正は履歴を残して再確定」)
 */
export class ClosingPeriod extends AggregateRoot {
  private constructor(private props: ClosingPeriodProps) {
    super();
  }

  static open(input: {
    id: ClosingPeriodId;
    tenantId: TenantId;
    workplaceId: WorkplaceId;
    month: PayrollMonth;
  }): ClosingPeriod {
    return new ClosingPeriod({ ...input, events: [], version: Version.initial() });
  }

  static reconstitute(props: ClosingPeriodProps): ClosingPeriod {
    let closed = false;
    props.events.forEach((e, i) => {
      if (e.seq !== i + 1) throw new ValidationError("invalid_closing_events");
      const close = e.kind.value === "close";
      if (close === closed) throw new ValidationError("invalid_closing_events");
      if (!close && e.reason === null) throw new ValidationError("invalid_closing_events");
      closed = close;
    });
    return new ClosingPeriod(props);
  }

  get isClosed(): boolean {
    return this.props.events.at(-1)?.kind.value === "close";
  }

  /** 最後の締めの連番(締めたときの集計の写しと結び付ける)。締めていなければ null */
  get closedSeq(): number | null {
    return this.isClosed ? this.props.events.at(-1)!.seq : null;
  }

  close(input: { by: UserId; now: Timestamp }): void {
    if (this.isClosed) throw new ConflictError("period_already_closed");
    this.append(ClosingEventKind.of("close"), input.by, null, input.now);
  }

  reopen(input: { by: UserId; reason: Reason; now: Timestamp }): void {
    if (!this.isClosed) throw new ConflictError("period_not_closed");
    this.append(ClosingEventKind.of("reopen"), input.by, input.reason, input.now);
  }

  /** 勤怠を変える前に呼ぶ。締め済みなら拒否する */
  ensureOpen(): void {
    if (this.isClosed) throw new ConflictError("period_closed");
  }

  private append(kind: ClosingEventKind, by: UserId, reason: Reason | null, now: Timestamp): void {
    if (this.props.events.length >= MAX_EVENTS) throw new ValidationError("too_many_closing_events");
    const seq = this.props.events.length + 1;
    this.props = { ...this.props, events: [...this.props.events, { seq, kind, by, reason, at: now }] };
    this.record({
      type: AuditAction.of(`closing.${kind.value}`),
      subject: AuditSubject.ref("closing_period", this.props.id),
      occurredAt: now,
      data: AuditData.of({ month: this.props.month.value, workplaceId: this.props.workplaceId.value, seq }),
    });
  }

  get id(): ClosingPeriodId {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get workplaceId(): WorkplaceId {
    return this.props.workplaceId;
  }
  get month(): PayrollMonth {
    return this.props.month;
  }
  get events(): readonly ClosingEvent[] {
    return this.props.events;
  }
  get version(): Version {
    return this.props.version;
  }
}

const TOTAL_KEYS = [
  "deferredOvertimeSeconds",
  "workedSeconds",
  "statutorySeconds",
  "withinScheduledSeconds",
  "extraWithinStatutorySeconds",
  "overtimeSeconds",
  "overtimeOver60hSeconds",
  "lateNightSeconds",
  "legalHolidaySeconds",
  "paidLeaveSeconds",
] as const satisfies readonly (keyof PeriodTotals)[];

/** 月度の区分別の時間数(値オブジェクト)。どの区分も 0 以上の整数の秒で、内訳は合計を超えない */
export class AttendanceTotals {
  private constructor(private readonly values: Readonly<Record<(typeof TOTAL_KEYS)[number], WorkDuration>>) {}
  static of(totals: PeriodTotals): AttendanceTotals {
    const w = (k: (typeof TOTAL_KEYS)[number]) => WorkDuration.ofSeconds(totals[k] ?? 0);
    const values = {
      deferredOvertimeSeconds: w("deferredOvertimeSeconds"),
      workedSeconds: w("workedSeconds"),
      statutorySeconds: w("statutorySeconds"),
      withinScheduledSeconds: w("withinScheduledSeconds"),
      extraWithinStatutorySeconds: w("extraWithinStatutorySeconds"),
      overtimeSeconds: w("overtimeSeconds"),
      overtimeOver60hSeconds: w("overtimeOver60hSeconds"),
      lateNightSeconds: w("lateNightSeconds"),
      legalHolidaySeconds: w("legalHolidaySeconds"),
      paidLeaveSeconds: w("paidLeaveSeconds"),
    };
    if (
      values.statutorySeconds.seconds + values.overtimeSeconds.seconds + values.legalHolidaySeconds.seconds !==
        values.workedSeconds.seconds + values.deferredOvertimeSeconds.seconds ||
      values.withinScheduledSeconds.seconds + values.extraWithinStatutorySeconds.seconds >
        values.statutorySeconds.seconds ||
      values.lateNightSeconds.isGreaterThan(values.workedSeconds) ||
      values.overtimeOver60hSeconds.isGreaterThan(values.overtimeSeconds) ||
      values.legalHolidaySeconds.isGreaterThan(values.workedSeconds)
    )
      throw new ValidationError("invalid_attendance_totals");
    return new AttendanceTotals(values);
  }
  get(key: (typeof TOTAL_KEYS)[number]): WorkDuration {
    return this.values[key];
  }
  toJSON(): Record<string, number> {
    return Object.fromEntries(
      TOTAL_KEYS.filter((k) => k !== "deferredOvertimeSeconds" || this.values[k].seconds > 0).map((k) => [
        k,
        this.values[k].seconds,
      ]),
    );
  }
}

/**
 * 締めた時点の集計の写し(1人分)。締め直すたびに新しい写しを作り、古い写しも残す。
 * 締め済みの月度からしか作れない。
 */
export class ClosingSnapshot {
  private constructor(
    readonly closingPeriodId: ClosingPeriodId,
    readonly closingSeq: number,
    readonly employeeId: EmployeeId,
    readonly totals: AttendanceTotals,
    readonly engineVersion: EngineVersion,
    readonly flex: FlexClosingSummary | null,
    readonly manifest: CalculationManifest | null,
    private readonly capturedReport: CalculationResult | null,
  ) {}

  get report(): CalculationResult | null {
    return this.capturedReport ? structuredClone(this.capturedReport) : null;
  }

  static take(input: {
    period: ClosingPeriod;
    employeeId: EmployeeId;
    totals: AttendanceTotals;
    engineVersion: EngineVersion;
    flex?: FlexClosingSummary | null;
    manifest?: CalculationManifest | null;
    report?: CalculationResult | null;
  }): ClosingSnapshot {
    const seq = input.period.closedSeq;
    if (seq === null) throw new ConflictError("period_not_closed");
    ClosingSnapshot.validateFlex(input.totals, input.flex ?? null);
    ClosingSnapshot.validateReport(input.totals, input.report ?? null);
    return new ClosingSnapshot(
      input.period.id,
      seq,
      input.employeeId,
      input.totals,
      input.engineVersion,
      input.flex ?? null,
      input.manifest ?? null,
      input.report ? structuredClone(input.report) : null,
    );
  }

  static reconstitute(input: {
    closingPeriodId: ClosingPeriodId;
    closingSeq: number;
    employeeId: EmployeeId;
    totals: AttendanceTotals;
    engineVersion: EngineVersion;
    flex?: FlexClosingSummary | null;
    manifest?: CalculationManifest | null;
    report?: CalculationResult | null;
  }): ClosingSnapshot {
    if (!Number.isSafeInteger(input.closingSeq) || input.closingSeq < 1)
      throw new ValidationError("invalid_closing_seq");
    ClosingSnapshot.validateFlex(input.totals, input.flex ?? null);
    ClosingSnapshot.validateReport(input.totals, input.report ?? null);
    return new ClosingSnapshot(
      input.closingPeriodId,
      input.closingSeq,
      input.employeeId,
      input.totals,
      input.engineVersion,
      input.flex ?? null,
      input.manifest ?? null,
      input.report ? structuredClone(input.report) : null,
    );
  }
  private static validateReport(totals: AttendanceTotals, report: CalculationResult | null): void {
    if (!report) return;
    const captured = AttendanceTotals.of(report.totals);
    if (TOTAL_KEYS.some((key) => captured.get(key).seconds !== totals.get(key).seconds))
      throw new ValidationError("closing_report_totals_mismatch");
  }
  private static validateFlex(totals: AttendanceTotals, flex: FlexClosingSummary | null): void {
    if (!flex) return;
    const s = flex.summary;
    if (
      s.get("actualSeconds").seconds + totals.get("legalHolidaySeconds").seconds !==
        totals.get("workedSeconds").seconds ||
      s.get("overtimeSeconds").seconds !== totals.get("overtimeSeconds").seconds ||
      s.get("leaveSeconds").seconds !== totals.get("paidLeaveSeconds").seconds
    )
      throw new ValidationError("closing_flex_totals_mismatch");
  }
}

export interface ClosingPeriodRepository {
  find(tenantId: TenantId, workplaceId: WorkplaceId, month: PayrollMonth): Promise<ClosingPeriod | null>;
  /** 事業場・月度ごとに1つ。重なれば commit が競合になる */
  add(period: ClosingPeriod): void;
  /** 勤怠の変更と同じ作業単位に積む。読み取り後に締められていれば全体を競合として取り消す */
  guardOpen(period: ClosingPeriod): void;
  /** 読み込んだ版のときだけ、増えた出来事を追記する(同時の締めは一方が競合になる) */
  update(period: ClosingPeriod): void;
  /** 指定した締めの写し。解除・締め直し後も以前の連番を読める */
  listSnapshots(tenantId: TenantId, periodId: ClosingPeriodId, closingSeq: number): Promise<ClosingSnapshot[]>;
  addSnapshots(tenantId: TenantId, snapshots: readonly ClosingSnapshot[]): void;
}
