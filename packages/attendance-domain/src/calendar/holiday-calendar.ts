import type { DayContext } from "@kumibase/attendance-engine";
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
import type { CalendarDayKind, CalendarOverrideId, DaysOfWeek } from "../shared/values.ts";
import type { WorkRule } from "../work-rule/work-rule.ts";

/** 所定休日の定め(値オブジェクト) */
export class HolidayPattern {
  private constructor(
    readonly holidayWeekdays: DaysOfWeek,
    readonly includeNationalHolidays: boolean,
  ) {}
  /** 毎週の所定休日の曜日。7曜日すべてを休日にはできない */
  static of(holidayWeekdays: DaysOfWeek, includeNationalHolidays: boolean): HolidayPattern {
    if (holidayWeekdays.values.length > 6) throw new ValidationError("too_many_holiday_weekdays");
    return new HolidayPattern(holidayWeekdays, includeNationalHolidays);
  }
}

export type HolidayCalendarProps = {
  workplaceId: WorkplaceId;
  tenantId: TenantId;
  history: EffectiveHistory<HolidayPattern>;
  version: Version;
  updatedAt: Timestamp;
};

/** 休日カレンダー(事業場ごとに1つ)。所定休日の曜日と、国民の祝日を休日にするかを版で持つ */
export class HolidayCalendar extends AggregateRoot {
  private constructor(private props: HolidayCalendarProps) {
    super();
  }

  static start(input: {
    workplaceId: WorkplaceId;
    tenantId: TenantId;
    effectiveFrom: CalendarDate;
    pattern: HolidayPattern;
    now: Timestamp;
  }): HolidayCalendar {
    const c = new HolidayCalendar({
      workplaceId: input.workplaceId,
      tenantId: input.tenantId,
      history: EffectiveHistory.start(input.effectiveFrom, input.pattern),
      version: Version.initial(),
      updatedAt: input.now,
    });
    c.revised(input.effectiveFrom, input.pattern, input.now);
    return c;
  }

  static reconstitute(props: HolidayCalendarProps): HolidayCalendar {
    return new HolidayCalendar(props);
  }

  revise(effectiveFrom: CalendarDate, pattern: HolidayPattern, now: Timestamp): void {
    this.props = { ...this.props, history: this.props.history.append(effectiveFrom, pattern), updatedAt: now };
    this.revised(effectiveFrom, pattern, now);
  }

  /** Correct a not-yet-effective version without changing the repository's original evidence. */
  replaceFuture(target: CalendarDate, value: HolidayPattern, today: CalendarDate, now: Timestamp): void {
    this.props = {
      ...this.props,
      history: correctFutureHistory(this.props.history, target, today, value),
      updatedAt: now,
    };
    this.record({
      type: AuditAction.of("holiday_calendar.replace_future"),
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
      type: AuditAction.of("holiday_calendar.cancel_future"),
      subject: AuditSubject.ref("workplace", this.props.workplaceId),
      occurredAt: now,
      data: AuditData.of({ effectiveFrom: target.value }),
    });
  }

  patternOn(date: CalendarDate): HolidayPattern | null {
    return this.props.history.on(date);
  }

  private revised(effectiveFrom: CalendarDate, p: HolidayPattern, now: Timestamp): void {
    this.record({
      type: AuditAction.of("holiday_calendar.revise"),
      subject: AuditSubject.ref("workplace", this.props.workplaceId),
      occurredAt: now,
      data: AuditData.of({
        effectiveFrom: effectiveFrom.value,
        holidayWeekdays: p.holidayWeekdays.values.map(String),
        includeNationalHolidays: p.includeNationalHolidays,
      }),
    });
  }

  get workplaceId(): WorkplaceId {
    return this.props.workplaceId;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get history(): EffectiveHistory<HolidayPattern> {
    return this.props.history;
  }
  get version(): Version {
    return this.props.version;
  }
  get updatedAt(): Timestamp {
    return this.props.updatedAt;
  }
}

export interface HolidayCalendarRepository {
  findByWorkplace(tenantId: TenantId, workplaceId: WorkplaceId): Promise<HolidayCalendar | null>;
  add(calendar: HolidayCalendar): void;
  update(calendar: HolidayCalendar): void;
  correctFuture(calendar: HolidayCalendar, target: CalendarDate, meta: FutureSettingCorrection): void;
}

export type CalendarOverrideProps = {
  id: CalendarOverrideId;
  tenantId: TenantId;
  workplaceId: WorkplaceId;
  date: CalendarDate;
  kind: CalendarDayKind;
  createdAt: Timestamp;
};

/** 暦の個別の指定(振替休日・会社の休日・法定休日の指定など)。事業場・日付ごとに1つ */
export class CalendarOverride extends AggregateRoot {
  private constructor(private props: CalendarOverrideProps) {
    super();
  }

  static set(props: CalendarOverrideProps): CalendarOverride {
    const o = new CalendarOverride(props);
    o.event("calendar_override.set", props.createdAt, { date: props.date.value, kind: props.kind.value });
    return o;
  }

  static reconstitute(props: CalendarOverrideProps): CalendarOverride {
    return new CalendarOverride(props);
  }

  /** 指定を取り消す(リポジトリが行を消す)。取り消したことは監査ログに残す */
  remove(now: Timestamp): void {
    this.event("calendar_override.remove", now, { date: this.props.date.value });
  }

  private event(action: string, now: Timestamp, data: Record<string, unknown>): void {
    this.record({
      type: AuditAction.of(action),
      subject: AuditSubject.ref("workplace", this.props.workplaceId),
      occurredAt: now,
      data: AuditData.of(data),
    });
  }

  get id(): CalendarOverrideId {
    return this.props.id;
  }
  get tenantId(): TenantId {
    return this.props.tenantId;
  }
  get workplaceId(): WorkplaceId {
    return this.props.workplaceId;
  }
  get date(): CalendarDate {
    return this.props.date;
  }
  get kind(): CalendarDayKind {
    return this.props.kind;
  }
  get createdAt(): Timestamp {
    return this.props.createdAt;
  }
}

export interface CalendarOverrideRepository {
  listByWorkplace(
    tenantId: TenantId,
    workplaceId: WorkplaceId,
    from: CalendarDate,
    to: CalendarDate,
  ): Promise<CalendarOverride[]>;
  /** 事業場・日付ごとに1つ。同じ日の指定があれば commit が競合になる */
  add(override: CalendarOverride): void;
  remove(override: CalendarOverride): void;
}

/** 国民の祝日(ポート)。祝日のデータは法域の実装が持つ */
export interface NationalHolidays {
  isHoliday(date: CalendarDate): boolean;
}

/**
 * 勤務の暦(ドメインサービス)。就業規則・休日カレンダー・個別の指定・祝日から、日ごとの休日の区分を決める。
 * 優先順: 個別の指定 > 法定休日の曜日 > 所定休日の曜日・祝日
 */
export class WorkCalendar {
  private readonly overrides: ReadonlyMap<string, CalendarDayKind>;

  constructor(
    private readonly rule: WorkRule,
    private readonly calendar: HolidayCalendar,
    overrides: readonly CalendarOverride[],
    private readonly nationalHolidays: NationalHolidays,
  ) {
    if (!rule.workplaceId.equals(calendar.workplaceId)) throw new ValidationError("workplace_mismatch");
    for (const o of overrides)
      if (!o.workplaceId.equals(rule.workplaceId)) throw new ValidationError("workplace_mismatch");
    this.overrides = new Map(overrides.map((o) => [o.date.value, o.kind]));
  }

  /** 休日の区分(所定の勤務は含まない)。規則・カレンダーの適用前の日なら null */
  dayOn(date: CalendarDate): Omit<DayContext, "schedule"> | null {
    const terms = this.rule.termsOn(date);
    const pattern = this.calendar.patternOn(date);
    if (!terms || !pattern) return null;
    const override = this.overrides.get(date.value);
    if (override) {
      return {
        legalHoliday: override.value === "legal_holiday",
        scheduledHoliday: override.value !== "workday",
      };
    }
    const legal = terms.legalHoliday.kind === "weekday" && terms.legalHoliday.day!.value === date.weekday;
    const scheduled =
      legal ||
      pattern.holidayWeekdays.has(date.weekday) ||
      (pattern.includeNationalHolidays && this.nationalHolidays.isHoliday(date));
    return { legalHoliday: legal, scheduledHoliday: scheduled };
  }

  /**
   * 休日が1日も無い週の起算日(労基法35条1項「毎週少なくとも1回」の確認)。
   * 法定休日を暦で指定する(4週4日の変形休日制)場合は週ごとの確認をしない。
   */
  weeksWithoutHoliday(from: CalendarDate, to: CalendarDate): CalendarDate[] {
    const result: CalendarDate[] = [];
    let date = from;
    while (!date.isAfter(to)) {
      const terms = this.rule.termsOn(date);
      if (terms && terms.legalHoliday.kind === "weekday" && date.weekday === terms.weekStart.value) {
        let found = false;
        for (let i = 0; i < 7; i++) if (this.dayOn(date.plusDays(i))?.scheduledHoliday) found = true;
        if (!found) result.push(date);
      }
      date = date.plusDays(1);
    }
    return result;
  }
}
