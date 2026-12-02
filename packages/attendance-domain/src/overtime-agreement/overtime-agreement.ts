import type { Agreement36, Finding } from "@kumibase/attendance-compliance";
import { anniversaryAfterYears } from "@kumibase/datetime";
import {
  AggregateRoot,
  AuditAction,
  AuditData,
  AuditSubject,
  CalendarDate,
  ConflictError,
  type EmployeeId,
  type TenantId,
  type Timestamp,
  ValidationError,
  Version,
  type WorkplaceId,
} from "@kumibase/platform-domain";

import {
  type Agreement36FindingId,
  type Agreement36Id,
  FindingCode,
  FindingSeverity,
  WorkDuration,
} from "../shared/values.ts";

/** 年の上限の目安(366日 × 24時間)。これを超える協定値は入力の誤り */
const YEAR = WorkDuration.ofSeconds(366 * 86_400);
const MONTH = WorkDuration.ofSeconds(31 * 86_400);

/** 協定で定める時間外労働の上限と特別条項(値オブジェクト) */
export class OvertimeLimits {
  private constructor(
    readonly generalMonthly: WorkDuration,
    readonly generalAnnual: WorkDuration,
    readonly special: {
      readonly monthlyWithHoliday: WorkDuration;
      readonly annual: WorkDuration;
      readonly maxMonthsOverGeneral: number;
    } | null,
    readonly yearlyVariable: boolean,
  ) {}

  /**
   * 協定の内容の整合を確かめる(法定の上限を超えていないかは、法域の規則を使う判定 evaluateAgreement36 が見る)。
   * - 月の上限は年の上限以下
   * - 特別条項は、限度時間より大きい上限を定めるもの。回数は年0〜12回（年のみ特別条項なら0回。法定上限は規則のポートで検証）
   */
  static of(input: {
    generalMonthly: WorkDuration;
    generalAnnual: WorkDuration;
    special: { monthlyWithHoliday: WorkDuration; annual: WorkDuration; maxMonthsOverGeneral: number } | null;
    yearlyVariable: boolean;
  }): OvertimeLimits {
    const { generalMonthly: m, generalAnnual: y, special: s } = input;
    if ((m.seconds === 0 && y.seconds !== 0) || m.isGreaterThan(MONTH) || y.isGreaterThan(YEAR) || m.isGreaterThan(y))
      throw new ValidationError("invalid_overtime_limits");
    if (s) {
      if (
        !s.monthlyWithHoliday.isGreaterThan(m) ||
        s.monthlyWithHoliday.isGreaterThan(MONTH) ||
        y.isGreaterThan(s.annual) ||
        s.annual.isGreaterThan(YEAR) ||
        !Number.isSafeInteger(s.maxMonthsOverGeneral) ||
        s.maxMonthsOverGeneral < 0 ||
        s.maxMonthsOverGeneral > 12
      )
        throw new ValidationError("invalid_overtime_special");
    }
    return new OvertimeLimits(m, y, s ? { ...s } : null, input.yearlyVariable);
  }
}

export type OvertimeAgreementProps = {
  id: Agreement36Id;
  tenantId: TenantId;
  workplaceId: WorkplaceId;
  /** 対象期間(1年)の起算日 */
  periodStart: CalendarDate;
  limits: OvertimeLimits;
  /** 労働基準監督署に届け出た日。届け出た後は内容を変えられない */
  filedOn: CalendarDate | null;
  version: Version;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/**
 * 36協定(時間外・休日労働に関する協定。労基法36条)。事業場ごと、対象期間1年ごとに1つ。
 * 届け出るまでは内容を直せ、届け出た後は変えられない(変えるときは新しい協定を結び直す)。
 */
export class OvertimeAgreement extends AggregateRoot {
  private constructor(private props: OvertimeAgreementProps) {
    super();
  }

  static draft(input: {
    id: Agreement36Id;
    tenantId: TenantId;
    workplaceId: WorkplaceId;
    periodStart: CalendarDate;
    limits: OvertimeLimits;
    now: Timestamp;
  }): OvertimeAgreement {
    const { now, ...rest } = input;
    const a = new OvertimeAgreement({
      ...rest,
      filedOn: null,
      version: Version.initial(),
      createdAt: now,
      updatedAt: now,
    });
    a.event("overtime_agreement.draft", now, { periodStart: input.periodStart.value });
    return a;
  }

  static reconstitute(props: OvertimeAgreementProps): OvertimeAgreement {
    return new OvertimeAgreement(props);
  }

  revise(limits: OvertimeLimits, now: Timestamp): void {
    if (this.props.filedOn) throw new ConflictError("agreement_already_filed");
    this.props = { ...this.props, limits, updatedAt: now };
    this.event("overtime_agreement.revise", now, {});
  }

  /** 届け出た。届出日は対象期間の終わりより前に限る */
  file(filedOn: CalendarDate, now: Timestamp): void {
    if (this.props.filedOn) throw new ConflictError("agreement_already_filed");
    if (!filedOn.isBefore(this.periodEnd)) throw new ValidationError("agreement_filed_after_period");
    this.props = { ...this.props, filedOn, updatedAt: now };
    this.event("overtime_agreement.file", now, { filedOn: filedOn.value });
  }

  /** 対象期間の翌日(この日から効力がない) */
  get periodEnd(): CalendarDate {
    return CalendarDate.of(anniversaryAfterYears(this.props.periodStart.value, 1));
  }

  covers(date: CalendarDate): boolean {
    return !date.isBefore(this.props.periodStart) && date.isBefore(this.periodEnd);
  }

  /** 判定(attendance-compliance)に渡す形 */
  toEngine(): Agreement36 {
    const l = this.props.limits;
    const a: Agreement36 = {
      id: this.props.id.value,
      periodStart: this.props.periodStart.value,
      yearlyVariable: l.yearlyVariable,
      general: { monthly: l.generalMonthly.seconds, annual: l.generalAnnual.seconds },
    };
    if (l.special)
      a.special = {
        monthlyWithHoliday: l.special.monthlyWithHoliday.seconds,
        annual: l.special.annual.seconds,
        maxMonthsOverGeneral: l.special.maxMonthsOverGeneral,
      };
    return a;
  }

  private event(action: string, now: Timestamp, data: Record<string, unknown>): void {
    this.record({
      type: AuditAction.of(action),
      subject: AuditSubject.ref("overtime_agreement", this.props.id),
      occurredAt: now,
      data: AuditData.of({ workplaceId: this.props.workplaceId.value, ...data }),
    });
  }

  get id(): Agreement36Id {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get workplaceId(): WorkplaceId {
    return this.props.workplaceId;
  }
  get periodStart(): CalendarDate {
    return this.props.periodStart;
  }
  get limits(): OvertimeLimits {
    return this.props.limits;
  }
  get filedOn(): CalendarDate | null {
    return this.props.filedOn;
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

export interface OvertimeAgreementRepository {
  findById(tenantId: TenantId, id: Agreement36Id): Promise<OvertimeAgreement | null>;
  listByWorkplace(tenantId: TenantId, workplaceId: WorkplaceId): Promise<OvertimeAgreement[]>;
  /** 事業場・起算日ごとに1つ */
  add(agreement: OvertimeAgreement): void;
  update(agreement: OvertimeAgreement): void;
}

export type OvertimeFindingProps = {
  id: Agreement36FindingId;
  tenantId: TenantId;
  agreementId: Agreement36Id;
  employeeId: EmployeeId;
  /** 該当する月度の初日(年単位の指摘では対象期間の起算日) */
  periodStart: CalendarDate;
  code: FindingCode;
  severity: FindingSeverity;
  detectedAt: Timestamp;
  notifiedAt: Timestamp | null;
};

/**
 * 36協定の判定結果(1人・1月度・1指摘)。同じ指摘を何度も通知しないために残す。
 * 協定・従業員・月度・指摘の種類で一意。
 */
export class OvertimeFinding extends AggregateRoot {
  private constructor(private props: OvertimeFindingProps) {
    super();
  }

  /** 判定の結果から作る */
  static detect(input: {
    id: Agreement36FindingId;
    tenantId: TenantId;
    agreementId: Agreement36Id;
    employeeId: EmployeeId;
    finding: Finding;
    now: Timestamp;
  }): OvertimeFinding {
    const f = new OvertimeFinding({
      id: input.id,
      tenantId: input.tenantId,
      agreementId: input.agreementId,
      employeeId: input.employeeId,
      periodStart: CalendarDate.of(input.finding.periodStart),
      code: FindingCode.of(input.finding.code),
      severity: FindingSeverity.of(input.finding.severity),
      detectedAt: input.now,
      notifiedAt: null,
    });
    f.record({
      type: AuditAction.of("overtime_agreement.detect"),
      subject: AuditSubject.ref("employee", input.employeeId),
      occurredAt: input.now,
      data: AuditData.of({
        agreementId: input.agreementId.value,
        periodStart: input.finding.periodStart,
        code: input.finding.code,
        severity: input.finding.severity,
      }),
    });
    return f;
  }

  static reconstitute(props: OvertimeFindingProps): OvertimeFinding {
    return new OvertimeFinding(props);
  }

  /** 通知した。通知は一度だけ */
  markNotified(now: Timestamp): void {
    if (this.props.notifiedAt) throw new ConflictError("finding_already_notified");
    this.props = { ...this.props, notifiedAt: now };
  }

  /** 重複の判定に使うキー */
  get dedupeKey(): string {
    return [
      this.props.agreementId.value,
      this.props.employeeId.value,
      this.props.periodStart.value,
      this.props.code.value,
    ].join(":");
  }

  get id(): Agreement36FindingId {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get agreementId(): Agreement36Id {
    return this.props.agreementId;
  }
  get employeeId(): EmployeeId {
    return this.props.employeeId;
  }
  get periodStart(): CalendarDate {
    return this.props.periodStart;
  }
  get code(): FindingCode {
    return this.props.code;
  }
  get severity(): FindingSeverity {
    return this.props.severity;
  }
  get detectedAt(): Timestamp {
    return this.props.detectedAt;
  }
  get notifiedAt(): Timestamp | null {
    return this.props.notifiedAt;
  }
}

export interface OvertimeFindingRepository {
  /** 協定・従業員・月度・指摘の種類で一意。同じ指摘があれば commit が競合になる(呼び出し側は無視してよい) */
  add(finding: OvertimeFinding): void;
  listUnnotified(tenantId: TenantId): Promise<OvertimeFinding[]>;
  saveNotified(finding: OvertimeFinding): void;
}
