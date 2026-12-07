import {
  AggregateRoot,
  AuditAction,
  AuditData,
  AuditSubject,
  CalendarDate,
  EffectiveHistory,
  type TenantId,
  type Timestamp,
  ValidationError,
  Version,
  requireText,
} from "@kumibase/platform-domain";

import { correctFutureHistory } from "../shared/future-history.ts";
import type { FutureSettingCorrection } from "../shared/future-setting-correction.ts";
import {
  DaySchedule,
  type FlexFrameBasis,
  type SettlementMonths,
  type WorkDuration,
  WorkSystemKind,
  type WorkSystemId,
  type WorkSystemName,
} from "../shared/values.ts";

export type FlexOperationReview = {
  agreementReference: string;
  rulesReference: string;
  autonomousStartEnd: true;
  noCarry: true;
  settlementAnchorDate?: string | undefined;
  agreementFiledOn?: string | undefined;
  partialPeriodMethod?: "calendar_days" | undefined;
};
export function flexOperationReview(value: unknown): FlexOperationReview {
  if (
    !value ||
    typeof value !== "object" ||
    !("agreementReference" in value) ||
    !("rulesReference" in value) ||
    !("autonomousStartEnd" in value) ||
    value.autonomousStartEnd !== true ||
    !("noCarry" in value) ||
    value.noCarry !== true
  )
    throw new ValidationError("flex_operation_review_required");
  if (typeof value.agreementReference !== "string" || typeof value.rulesReference !== "string")
    throw new ValidationError("flex_operation_review_required");
  const extras: { settlementAnchorDate?: string; agreementFiledOn?: string; partialPeriodMethod?: "calendar_days" } =
    {};
  if ("settlementAnchorDate" in value && value.settlementAnchorDate !== undefined) {
    if (typeof value.settlementAnchorDate !== "string") throw new ValidationError("invalid_flex_operation_review");
    extras.settlementAnchorDate = CalendarDate.of(value.settlementAnchorDate).value;
  }
  if ("agreementFiledOn" in value && value.agreementFiledOn !== undefined) {
    if (typeof value.agreementFiledOn !== "string") throw new ValidationError("invalid_flex_operation_review");
    extras.agreementFiledOn = CalendarDate.of(value.agreementFiledOn).value;
  }
  if ("partialPeriodMethod" in value && value.partialPeriodMethod !== undefined) {
    if (value.partialPeriodMethod !== "calendar_days") throw new ValidationError("invalid_flex_operation_review");
    extras.partialPeriodMethod = "calendar_days";
  }
  if (extras.agreementFiledOn && extras.settlementAnchorDate && extras.agreementFiledOn > extras.settlementAnchorDate)
    throw new ValidationError("invalid_flex_operation_review");
  return Object.freeze({
    ...extras,
    agreementReference: requireText(value.agreementReference, "flex_agreement_reference", 1000),
    rulesReference: requireText(value.rulesReference, "flex_rules_reference", 1000),
    autonomousStartEnd: true,
    noCarry: true,
  });
}

/** フレックスタイム制の定め(労使協定の内容。労基法32条の3) */
export type FlexSettings = {
  readonly settlementMonths: SettlementMonths;
  readonly frameBasis: FlexFrameBasis;
  /** 清算期間の総労働時間(所定)。省略すれば法定の総枠 */
  readonly contractSeconds: WorkDuration | null;
  /** 年休取得日に清算期間へ算入する標準となる1日の労働時間。旧版では未設定。 */
  readonly standardDaySeconds?: WorkDuration;
  readonly operationReview?: FlexOperationReview;
};

/**
 * 労働時間制の定め(値オブジェクト)。
 * - 固定時間制: 所定の始業・終業・休憩を持つ
 * - 1か月単位の変形労働時間制: 日ごとの所定はシフト(ShiftAssignment)で持つ
 * - フレックスタイム制: 清算期間などの定めを持つ
 */
export class WorkSystemDefinition {
  private constructor(
    readonly kind: WorkSystemKind,
    readonly schedule: DaySchedule | null,
    readonly flex: FlexSettings | null,
    readonly fixedWeekdays: readonly { readonly day: number; readonly schedule: DaySchedule | null }[] | null = null,
  ) {}

  static fixed(
    schedule: DaySchedule,
    weekdays: readonly { day: number; schedule: DaySchedule | null }[] | null = null,
  ): WorkSystemDefinition {
    if (
      weekdays &&
      (weekdays.length !== 7 ||
        new Set(weekdays.map((d) => d.day)).size !== 7 ||
        weekdays.some((d) => !Number.isInteger(d.day) || d.day < 0 || d.day > 6))
    )
      throw new ValidationError("invalid_fixed_weekdays");
    return new WorkSystemDefinition(
      WorkSystemKind.of("fixed"),
      schedule,
      null,
      weekdays ? Object.freeze(weekdays.map((d) => Object.freeze({ ...d }))) : null,
    );
  }
  scheduleOn(weekday: number): DaySchedule | null {
    return this.fixedWeekdays ? (this.fixedWeekdays.find((d) => d.day === weekday)?.schedule ?? null) : this.schedule;
  }
  static parseFixedWeekdays(raw: string | null): readonly { day: number; schedule: DaySchedule | null }[] | null {
    if (raw === null) return null;
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) throw new ValidationError("invalid_fixed_weekdays");
    return value.map((item: unknown) => {
      if (
        !item ||
        typeof item !== "object" ||
        !("day" in item) ||
        typeof item.day !== "number" ||
        !("schedule" in item)
      )
        throw new ValidationError("invalid_fixed_weekdays");
      const schedule = item.schedule;
      if (schedule === null) return { day: item.day, schedule: null };
      if (
        !schedule ||
        typeof schedule !== "object" ||
        !("start" in schedule) ||
        typeof schedule.start !== "number" ||
        !("end" in schedule) ||
        typeof schedule.end !== "number" ||
        !("breakSeconds" in schedule) ||
        typeof schedule.breakSeconds !== "number"
      )
        throw new ValidationError("invalid_fixed_weekdays");
      return {
        day: item.day,
        schedule: DaySchedule.of({ start: schedule.start, end: schedule.end, breakSeconds: schedule.breakSeconds }),
      };
    });
  }

  static monthlyVariable(): WorkSystemDefinition {
    return new WorkSystemDefinition(WorkSystemKind.of("monthly_variable"), null, null);
  }

  static flexTime(settings: FlexSettings): WorkSystemDefinition {
    if (settings.operationReview)
      settings = { ...settings, operationReview: flexOperationReview(settings.operationReview) };
    // 清算期間が1か月を超えるときの不足時間の繰越はできない(エンジンの前提と同じ)
    if (settings.contractSeconds && settings.contractSeconds.seconds === 0)
      throw new ValidationError("invalid_flex_contract_seconds");
    if (
      settings.standardDaySeconds &&
      (settings.standardDaySeconds.seconds === 0 || settings.standardDaySeconds.seconds > 86400)
    )
      throw new ValidationError("invalid_flex_standard_day");
    return new WorkSystemDefinition(WorkSystemKind.of("flex"), null, settings);
  }

  /** 永続化された形から作り直す。種類と中身の組み合わせを検証する */
  static reconstitute(input: {
    kind: WorkSystemKind;
    schedule: DaySchedule | null;
    flex: FlexSettings | null;
    fixedWeekdays?: readonly { day: number; schedule: DaySchedule | null }[] | null;
  }): WorkSystemDefinition {
    const { kind, schedule, flex } = input;
    if (kind.value === "fixed" && schedule && !flex)
      return WorkSystemDefinition.fixed(schedule, input.fixedWeekdays ?? null);
    if (input.fixedWeekdays) throw new ValidationError("invalid_work_system_definition");
    if (kind.value === "monthly_variable" && !schedule && !flex) return WorkSystemDefinition.monthlyVariable();
    if (kind.value === "flex" && !schedule && flex) return WorkSystemDefinition.flexTime(flex);
    throw new ValidationError("invalid_work_system_definition");
  }
}

export type WorkSystemProps = {
  id: WorkSystemId;
  tenantId: TenantId;
  name: WorkSystemName;
  history: EffectiveHistory<WorkSystemDefinition>;
  version: Version;
  createdAt: Timestamp;
  updatedAt: Timestamp;
};

/**
 * 勤務制度(名前の付いた労働時間制の定め。「本社 9-18 固定」「開発フレックス」など)。
 * 従業員には勤怠の割り当て(AttendanceAssignment)で結び付ける。定めの変更は版で表し、過去の日は当時の定めで計算する。
 * 版の切り替えは月度の初日にする(期間の途中で労働時間制は変えられない)。月度は事業場ごとに違うので、
 * その確認はアプリケーション層が就業規則と突き合わせて行う。
 */
export class WorkSystem extends AggregateRoot {
  private constructor(private props: WorkSystemProps) {
    super();
  }

  static create(input: {
    id: WorkSystemId;
    tenantId: TenantId;
    name: WorkSystemName;
    effectiveFrom: CalendarDate;
    definition: WorkSystemDefinition;
    now: Timestamp;
  }): WorkSystem {
    const w = new WorkSystem({
      id: input.id,
      tenantId: input.tenantId,
      name: input.name,
      history: EffectiveHistory.start(input.effectiveFrom, input.definition),
      version: Version.initial(),
      createdAt: input.now,
      updatedAt: input.now,
    });
    w.revised(input.effectiveFrom, input.definition, input.now, "work_system.create");
    return w;
  }

  static reconstitute(props: WorkSystemProps): WorkSystem {
    return new WorkSystem(props);
  }

  rename(name: WorkSystemName, now: Timestamp): void {
    if (this.props.name.equals(name)) return;
    this.props = { ...this.props, name, updatedAt: now };
    this.record({
      type: AuditAction.of("work_system.rename"),
      subject: AuditSubject.ref("work_system", this.props.id),
      occurredAt: now,
      data: AuditData.of({}),
    });
  }

  /** 定めを effectiveFrom から変える。最後の版より後の日に限る */
  revise(effectiveFrom: CalendarDate, definition: WorkSystemDefinition, now: Timestamp): void {
    this.props = { ...this.props, history: this.props.history.append(effectiveFrom, definition), updatedAt: now };
    this.revised(effectiveFrom, definition, now, "work_system.revise");
  }

  /** その日の定め。最初の版より前なら null */

  /** Correct a not-yet-effective version without changing the repository's original evidence. */
  replaceFuture(target: CalendarDate, value: WorkSystemDefinition, today: CalendarDate, now: Timestamp): void {
    this.props = {
      ...this.props,
      history: correctFutureHistory(this.props.history, target, today, value),
      updatedAt: now,
    };
    this.record({
      type: AuditAction.of("work_system.replace_future"),
      subject: AuditSubject.ref("work_system", this.props.id),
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
      type: AuditAction.of("work_system.cancel_future"),
      subject: AuditSubject.ref("work_system", this.props.id),
      occurredAt: now,
      data: AuditData.of({ effectiveFrom: target.value }),
    });
  }

  definitionOn(date: CalendarDate): WorkSystemDefinition | null {
    return this.props.history.on(date);
  }

  private revised(effectiveFrom: CalendarDate, d: WorkSystemDefinition, now: Timestamp, action: string): void {
    this.record({
      type: AuditAction.of(action),
      subject: AuditSubject.ref("work_system", this.props.id),
      occurredAt: now,
      data: AuditData.of({ effectiveFrom: effectiveFrom.value, kind: d.kind.value }),
    });
  }

  get id(): WorkSystemId {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get name(): WorkSystemName {
    return this.props.name;
  }
  get history(): EffectiveHistory<WorkSystemDefinition> {
    return this.props.history;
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

export interface WorkSystemRepository {
  findById(tenantId: TenantId, id: WorkSystemId): Promise<WorkSystem | null>;
  listByTenant(tenantId: TenantId): Promise<WorkSystem[]>;
  add(workSystem: WorkSystem): void;
  update(workSystem: WorkSystem): void;
  correctFuture(workSystem: WorkSystem, target: CalendarDate, meta: FutureSettingCorrection): void;
}
