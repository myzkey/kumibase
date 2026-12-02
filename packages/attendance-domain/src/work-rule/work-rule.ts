import {
  AggregateRoot,
  AuditAction,
  AuditData,
  AuditSubject,
  type CalendarDate,
  EffectiveHistory,
  type TenantId,
  type Timestamp,
  ValidationError,
  Version,
  type WorkplaceId,
} from "@kumibase/platform-domain";

import { correctFutureHistory } from "../shared/future-history.ts";
import type { FutureSettingCorrection } from "../shared/future-setting-correction.ts";
import { type ClosingDay, type DayOfWeek, PayrollMonth } from "../shared/values.ts";

/**
 * 法定休日の決め方(労基法35条)。
 * - weekday: 毎週この曜日
 * - calendar: 暦の個別の指定(CalendarOverride の legal_holiday)で決める。4週4日の変形休日制など
 */
export class LegalHolidayRule {
  private constructor(
    readonly kind: "weekday" | "calendar",
    readonly day: DayOfWeek | null,
  ) {}
  static weekday(day: DayOfWeek): LegalHolidayRule {
    return new LegalHolidayRule("weekday", day);
  }
  static calendar(): LegalHolidayRule {
    return new LegalHolidayRule("calendar", null);
  }
  equals(other: LegalHolidayRule): boolean {
    return other.kind === this.kind && other.day?.value === this.day?.value;
  }
}

/** 就業規則のうち、勤怠の集計にかかわる定め(値オブジェクト) */
export type WorkRuleTerms = {
  /** 週の起算曜日 */
  readonly weekStart: DayOfWeek;
  readonly closingDay: ClosingDay;
  /** 旧自動控除設定。原本互換のため保持するが、実績のない休憩の減算には使わない */
  readonly autoDeductBreak: boolean;
  readonly legalHoliday: LegalHolidayRule;
};

export type WorkRuleProps = {
  workplaceId: WorkplaceId;
  tenantId: TenantId;
  history: EffectiveHistory<WorkRuleTerms>;
  version: Version;
  updatedAt: Timestamp;
};

/** 締め日のもとで、その日が月度の初日か */
function isPeriodStart(date: CalendarDate, closingDay: ClosingDay): boolean {
  return PayrollMonth.containing(date, closingDay).period(closingDay).start.equals(date);
}

/**
 * 就業規則(事業場ごとに1つ)。週の起算曜日・締め日・休憩の自動控除・法定休日の決め方を版で持つ。
 * 不変条件: 版の切り替えは、それまでの締め日での月度の初日に限る(集計の期間の途中で規則を変えない)。
 */
export class WorkRule extends AggregateRoot {
  private constructor(private props: WorkRuleProps) {
    super();
  }

  static start(input: {
    workplaceId: WorkplaceId;
    tenantId: TenantId;
    effectiveFrom: CalendarDate;
    terms: WorkRuleTerms;
    now: Timestamp;
  }): WorkRule {
    if (!isPeriodStart(input.effectiveFrom, input.terms.closingDay))
      throw new ValidationError("work_rule_not_period_start");
    const r = new WorkRule({
      workplaceId: input.workplaceId,
      tenantId: input.tenantId,
      history: EffectiveHistory.start(input.effectiveFrom, input.terms),
      version: Version.initial(),
      updatedAt: input.now,
    });
    r.revised(input.effectiveFrom, input.terms, input.now);
    return r;
  }

  static reconstitute(props: WorkRuleProps): WorkRule {
    return new WorkRule(props);
  }

  revise(effectiveFrom: CalendarDate, terms: WorkRuleTerms, now: Timestamp): void {
    if (!isPeriodStart(effectiveFrom, this.props.history.latest.value.closingDay))
      throw new ValidationError("work_rule_not_period_start");
    this.props = { ...this.props, history: this.props.history.append(effectiveFrom, terms), updatedAt: now };
    this.revised(effectiveFrom, terms, now);
  }

  /** Correct a not-yet-effective version without changing the repository's original evidence. */
  replaceFuture(target: CalendarDate, value: WorkRuleTerms, today: CalendarDate, now: Timestamp): void {
    if (!isPeriodStart(target, value.closingDay)) throw new ValidationError("work_rule_not_period_start");
    this.props = {
      ...this.props,
      history: correctFutureHistory(this.props.history, target, today, value),
      updatedAt: now,
    };
    this.record({
      type: AuditAction.of("work_rule.replace_future"),
      subject: AuditSubject.ref("workplace", this.props.workplaceId),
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
      type: AuditAction.of("work_rule.cancel_future"),
      subject: AuditSubject.ref("workplace", this.props.workplaceId),
      occurredAt: now,
      data: AuditData.of({ effectiveFrom: target.value }),
    });
  }

  termsOn(date: CalendarDate): WorkRuleTerms | null {
    return this.props.history.on(date);
  }

  /** その日を含む月度。規則の適用前なら null */
  payrollMonthOf(date: CalendarDate): PayrollMonth | null {
    const t = this.termsOn(date);
    return t ? PayrollMonth.containing(date, t.closingDay) : null;
  }

  private revised(effectiveFrom: CalendarDate, t: WorkRuleTerms, now: Timestamp): void {
    this.record({
      type: AuditAction.of("work_rule.revise"),
      subject: AuditSubject.ref("workplace", this.props.workplaceId),
      occurredAt: now,
      data: AuditData.of({
        effectiveFrom: effectiveFrom.value,
        weekStart: t.weekStart.value,
        closingDay: t.closingDay.value,
        autoDeductBreak: t.autoDeductBreak,
        legalHoliday: t.legalHoliday.kind,
      }),
    });
  }

  get workplaceId(): WorkplaceId {
    return this.props.workplaceId;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get history(): EffectiveHistory<WorkRuleTerms> {
    return this.props.history;
  }
  get version(): Version {
    return this.props.version;
  }
  get updatedAt(): Timestamp {
    return this.props.updatedAt;
  }
}

export interface WorkRuleRepository {
  findByWorkplace(tenantId: TenantId, workplaceId: WorkplaceId): Promise<WorkRule | null>;
  add(rule: WorkRule): void;
  update(rule: WorkRule): void;
  correctFuture(rule: WorkRule, target: CalendarDate, meta: FutureSettingCorrection): void;
}
