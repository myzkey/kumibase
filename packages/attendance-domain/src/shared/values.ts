import type { DaySchedule as EngineDaySchedule } from "@kumibase/attendance-engine";
import type { LeaveGrantClass as EngineLeaveGrantClass } from "@kumibase/attendance-leave";
import { isValidLocalDate, parseLocalDate, periodOf, type Weekday } from "@kumibase/datetime";
import {
  CalendarDate,
  characterCount,
  requireInteger,
  requireOneOf,
  requireText,
  requireUuid,
  StringValue,
  ValidationError,
} from "@kumibase/platform-domain";

/**
 * 勤怠の値オブジェクト。共通基盤と同じ規則で作る(不変・生成時に検証・値で比べる)。
 * 時間の長さはすべて秒の整数(要件 3.1: 秒まで残し、労働者に不利な丸めをしない)。
 */

const HOUR = 3600;
const DAY = 86_400;

/** 上限・下限。画面の入力欄と DB の制約もここを参照する */
export const ATTENDANCE_LIMITS = {
  workSystemName: { max: 100 },
  /** 申請の理由・承認のコメント */
  reason: { max: 500 },
  comment: { max: 500 },
  userAgent: { max: 512 },
  /** 1件の打刻の修正申請で直せる打刻の数 */
  correctionsPerRequest: { max: 20 },
  /** 承認の段数 */
  approvalSteps: { min: 1, max: 5 },
  /** 1回の付与の日数(繰越を含めない1回分。法定は最大20日、会社独自の上乗せを見込む) */
  leaveGrantDays: { max: 40 },
  leaveObligationDays: { max: 366 },
  /** 時間単位の取得の1回の時間数 */
  leaveHours: { min: 1, max: 23 },
  /** フレックスタイム制の清算期間(月)。労基法32条の3 */
  flexSettlementMonths: { min: 1, max: 3 },
  engineVersion: { max: 32 },
  exportColumnLabel: { max: 80 },
  exportFormatName: { max: 64 },
  /** 打刻の時刻が、記録した時刻より先にずれてよい幅(端末の時計のずれ) */
  punchClockSkewSeconds: 300,
} as const;

/* ---------- 識別子 ---------- */

/** ID の値オブジェクトのクラスを作る。B で型を区別する(種類の違う ID を取り違えられない) */
function idClass<B extends string>(field: string) {
  return class Id extends StringValue {
    declare private readonly brand: B;
    // this に頼らない(PunchEventId.of を取り出して map に渡しても動く)
    static of(value: string): Id {
      return new Id(requireUuid(value, field));
    }
  };
}

export const WorkSystemId = idClass<"WorkSystemId">("work_system_id");
export type WorkSystemId = ReturnType<(typeof WorkSystemId)["of"]>;
export const ShiftAssignmentId = idClass<"ShiftAssignmentId">("shift_assignment_id");
export type ShiftAssignmentId = ReturnType<(typeof ShiftAssignmentId)["of"]>;
export const CalendarOverrideId = idClass<"CalendarOverrideId">("calendar_override_id");
export type CalendarOverrideId = ReturnType<(typeof CalendarOverrideId)["of"]>;
export const PunchEventId = idClass<"PunchEventId">("punch_event_id");
export type PunchEventId = ReturnType<(typeof PunchEventId)["of"]>;
export const AttendanceRequestId = idClass<"AttendanceRequestId">("request_id");
export type AttendanceRequestId = ReturnType<(typeof AttendanceRequestId)["of"]>;
export const LeaveGrantId = idClass<"LeaveGrantId">("leave_grant_id");
export type LeaveGrantId = ReturnType<(typeof LeaveGrantId)["of"]>;
export const LeaveUsageId = idClass<"LeaveUsageId">("leave_usage_id");
export type LeaveUsageId = ReturnType<(typeof LeaveUsageId)["of"]>;
export const Agreement36Id = idClass<"Agreement36Id">("agreement36_id");
export type Agreement36Id = ReturnType<(typeof Agreement36Id)["of"]>;
export const Agreement36FindingId = idClass<"Agreement36FindingId">("agreement36_finding_id");
export type Agreement36FindingId = ReturnType<(typeof Agreement36FindingId)["of"]>;
export const ClosingPeriodId = idClass<"ClosingPeriodId">("closing_period_id");
export type ClosingPeriodId = ReturnType<(typeof ClosingPeriodId)["of"]>;

/* ---------- 文字列 ---------- */

export class WorkSystemName extends StringValue {
  declare private readonly brand: "WorkSystemName";
  static of(value: string): WorkSystemName {
    return new WorkSystemName(requireText(value, "work_system_name", ATTENDANCE_LIMITS.workSystemName.max));
  }
}

/** 申請の理由・締めを解除する理由など */
export class Reason extends StringValue {
  declare private readonly brand: "Reason";
  static of(value: string): Reason {
    return new Reason(requireReasonText(value, "reason", ATTENDANCE_LIMITS.reason.max));
  }
}

/** 承認・却下のコメント */
export class Comment extends StringValue {
  declare private readonly brand: "Comment";
  static of(value: string): Comment {
    return new Comment(requireReasonText(value, "comment", ATTENDANCE_LIMITS.comment.max));
  }
}

// 理由・コメントは複数行を許す(改行とタブだけ。それ以外の制御文字は拒否)
// oxlint-disable-next-line no-control-regex -- 制御文字の検出が目的
const CONTROL_EXCEPT_NEWLINE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;

function requireReasonText(value: string, field: string, max: number): string {
  const v = value.trim().normalize("NFC").replaceAll("\r\n", "\n");
  if (v.length === 0) throw new ValidationError(`${field}_required`);
  if (characterCount(v) > max) throw new ValidationError(`${field}_too_long`);
  if (CONTROL_EXCEPT_NEWLINE.test(v)) throw new ValidationError(`invalid_${field}`);
  return v;
}

/** 打刻した端末の User-Agent(証跡)。長すぎる値は切り詰めず拒否する */
export class UserAgent extends StringValue {
  declare private readonly brand: "UserAgent";
  static of(value: string): UserAgent {
    return new UserAgent(requireText(value, "user_agent", ATTENDANCE_LIMITS.userAgent.max));
  }
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
const IPV6 = /^[0-9a-f:]{2,39}$/;

/** 打刻した端末の IP アドレス(証跡)。IPv6 は小文字に正規化する */
export class IpAddress extends StringValue {
  declare private readonly brand: "IpAddress";
  static of(value: string): IpAddress {
    const v = value.trim().toLowerCase();
    const v6 = v.includes(":") && IPV6.test(v) && (v.match(/::/g)?.length ?? 0) <= 1;
    if (!IPV4.test(v) && !v6) throw new ValidationError("invalid_ip_address");
    return new IpAddress(v);
  }
}

/** 締めた時点の集計エンジンの版(再計算との突き合わせに使う) */
export class EngineVersion extends StringValue {
  declare private readonly brand: "EngineVersion";
  static of(value: string): EngineVersion {
    const v = value.trim();
    if (!/^[0-9A-Za-z.+-]{1,32}$/.test(v)) throw new ValidationError("invalid_engine_version");
    return new EngineVersion(v);
  }
}

/* ---------- 区分 ---------- */

abstract class EnumValue<T extends string> {
  protected constructor(readonly value: T) {}
  equals(other: EnumValue<T>): boolean {
    return other.constructor === this.constructor && other.value === this.value;
  }
  toJSON(): string {
    return this.value;
  }
}

/** 区分の値オブジェクトのクラスを作る */
function enumClass<const V extends readonly string[]>(values: V, field: string) {
  return class Enum extends EnumValue<V[number]> {
    static readonly VALUES = values;
    static of(value: string): Enum {
      return new Enum(requireOneOf(values, value, field));
    }
  };
}

/** 労働時間制 */
export const WorkSystemKind = enumClass(["fixed", "flex", "monthly_variable"] as const, "work_system_kind");
export type WorkSystemKind = ReturnType<(typeof WorkSystemKind)["of"]>;
/** フレックスタイム制の法定労働時間の総枠の決め方(労基法32条の3第3項) */
export const FlexFrameBasis = enumClass(["statutory", "scheduled_days"] as const, "flex_frame_basis");
export type FlexFrameBasis = ReturnType<(typeof FlexFrameBasis)["of"]>;
/** 暦の個別の指定 */
export const CalendarDayKind = enumClass(["workday", "holiday", "legal_holiday"] as const, "calendar_day_kind");
export type CalendarDayKind = ReturnType<(typeof CalendarDayKind)["of"]>;
export const PunchKind = enumClass(["clock_in", "clock_out", "break_start", "break_end"] as const, "punch_kind");
export type PunchKind = ReturnType<(typeof PunchKind)["of"]>;
/** 打刻の経路。correction は承認された修正申請による打刻 */
export const PunchSource = enumClass(["web", "mobile", "api", "correction"] as const, "punch_source");
export type PunchSource = ReturnType<(typeof PunchSource)["of"]>;
export const RequestType = enumClass(["punch_correction", "leave", "break_waiver"] as const, "request_type");
export type RequestType = ReturnType<(typeof RequestType)["of"]>;
export const RequestStatus = enumClass(["pending", "approved", "rejected", "withdrawn"] as const, "request_status");
export type RequestStatus = ReturnType<(typeof RequestStatus)["of"]>;
export const Decision = enumClass(["approve", "reject"] as const, "decision");
export type Decision = ReturnType<(typeof Decision)["of"]>;
/** 有給の取得の単位。half は半日(0.5 日)、hours は時間単位(労基法39条4項) */
export const LeaveUnit = enumClass(["day", "half", "hours"] as const, "leave_unit");
export type LeaveUnit = ReturnType<(typeof LeaveUnit)["of"]>;
/** 有給の取得の由来。planned は計画年休(39条6項)、designated は使用者の時季指定(39条7項) */
export const LeaveOrigin = enumClass(["request", "planned", "designated"] as const, "leave_origin");
export type LeaveOrigin = ReturnType<(typeof LeaveOrigin)["of"]>;
/** 付与の由来。statutory は法定の自動計算、manual は手入力、proposal は付与の予定を承認したもの */
export const LeaveGrantSource = enumClass(["statutory", "manual", "proposal"] as const, "leave_grant_source");
export type LeaveGrantSource = ReturnType<(typeof LeaveGrantSource)["of"]>;
/** 有給の付与の区分(full は通常、daysN は週の所定労働日数が N 日の比例付与。労基則24条の3) */
export const LeaveGrantClass = enumClass(
  ["full", "days4", "days3", "days2", "days1"] as const satisfies readonly EngineLeaveGrantClass[],
  "leave_grant_class",
);
export type LeaveGrantClass = ReturnType<(typeof LeaveGrantClass)["of"]>;
export const ClosingEventKind = enumClass(["close", "reopen"] as const, "closing_event_kind");
export type ClosingEventKind = ReturnType<(typeof ClosingEventKind)["of"]>;
export const FindingSeverity = enumClass(["violation", "warning"] as const, "finding_severity");
export type FindingSeverity = ReturnType<(typeof FindingSeverity)["of"]>;
export const FindingCode = enumClass(
  [
    "agreement_general_exceeds_law",
    "agreement_special_exceeds_law",
    "monthly_over_agreement",
    "annual_over_agreement",
    "months_over_general_exceeded",
    "monthly_with_holiday_over_agreement",
    "law_monthly_100h",
    "law_multi_month_average_80h",
    "law_annual_720h",
    "approaching_monthly",
    "approaching_annual",
    "projected_monthly_over",
    "history_incomplete",
  ] as const,
  "finding_code",
);
export type FindingCode = ReturnType<(typeof FindingCode)["of"]>;

/* ---------- 数・時間 ---------- */

const WEEKDAYS: readonly Weekday[] = [0, 1, 2, 3, 4, 5, 6];

/** 曜日(0 = 日曜) */
export class DayOfWeek {
  private constructor(readonly value: Weekday) {}
  static of(value: number): DayOfWeek {
    return new DayOfWeek(WEEKDAYS[requireInteger(value, "day_of_week", 0, 6)]!);
  }
  equals(other: DayOfWeek): boolean {
    return other.value === this.value;
  }
  toJSON(): number {
    return this.value;
  }
}

/** 曜日の集合(所定休日の曜日など)。重複なしで昇順に正規化する */
export class DaysOfWeek {
  private constructor(readonly values: readonly Weekday[]) {}
  static of(values: readonly number[]): DaysOfWeek {
    const set = [...new Set(values.map((v) => DayOfWeek.of(v).value))].toSorted((a, b) => a - b);
    return new DaysOfWeek(set);
  }
  has(day: Weekday): boolean {
    return this.values.includes(day);
  }
  equals(other: DaysOfWeek): boolean {
    return other.values.join() === this.values.join();
  }
  toJSON(): number[] {
    return [...this.values];
  }
}

/** 時間の長さ(秒。0 以上の整数)。上限は1年分 */
export class WorkDuration {
  static readonly MAX = 366 * DAY;
  private constructor(readonly seconds: number) {}
  static ofSeconds(seconds: number): WorkDuration {
    return new WorkDuration(requireInteger(seconds, "duration", 0, WorkDuration.MAX));
  }
  static ofHours(hours: number): WorkDuration {
    return WorkDuration.ofSeconds(Math.round(hours * HOUR));
  }
  static zero(): WorkDuration {
    return new WorkDuration(0);
  }
  isGreaterThan(other: WorkDuration): boolean {
    return this.seconds > other.seconds;
  }
  equals(other: WorkDuration): boolean {
    return other.seconds === this.seconds;
  }
  toJSON(): number {
    return this.seconds;
  }
}

/**
 * 1日の所定の勤務(始業・終業・休憩)。0時からの秒。終業が 24 時を超えれば翌日にまたがる。
 * 不変条件: 始業は 0〜24 時未満、終業は始業より後で 24 時間以内、休憩は拘束時間より短い
 */
export class DaySchedule {
  private constructor(
    readonly start: number,
    readonly end: number,
    readonly breakSeconds: number,
  ) {}
  static of(input: { start: number; end: number; breakSeconds: number }): DaySchedule {
    const start = requireInteger(input.start, "schedule_start", 0, DAY - 1);
    const end = requireInteger(input.end, "schedule_end", start + 1, start + DAY);
    const breakSeconds = requireInteger(input.breakSeconds, "schedule_break", 0, end - start - 1);
    return new DaySchedule(start, end, breakSeconds);
  }
  /** 所定労働時間 */
  get workSeconds(): number {
    return this.end - this.start - this.breakSeconds;
  }
  get engine(): EngineDaySchedule {
    return { start: this.start, end: this.end, breakSeconds: this.breakSeconds };
  }
  equals(other: DaySchedule): boolean {
    return other.start === this.start && other.end === this.end && other.breakSeconds === this.breakSeconds;
  }
  toJSON(): { start: number; end: number; breakSeconds: number } {
    return this.engine;
  }
}

/** 締め日。0 は月末、1〜28 はその日(29〜31 日は月によって無いので選べない) */
export class ClosingDay {
  private constructor(readonly value: number) {}
  static of(value: number): ClosingDay {
    if (value !== 0) requireInteger(value, "closing_day", 1, 28);
    return new ClosingDay(value);
  }
  static endOfMonth(): ClosingDay {
    return new ClosingDay(0);
  }
  equals(other: ClosingDay): boolean {
    return other.value === this.value;
  }
  toJSON(): number {
    return this.value;
  }
}

/** 月度(締め日で区切った1か月)。year・month は月度の終わりの年月 */
export class PayrollMonth {
  private constructor(
    readonly year: number,
    readonly month: number,
  ) {}
  static of(value: string): PayrollMonth {
    const m = /^(\d{4})-(\d{2})$/.exec(value);
    if (!m) throw new ValidationError("invalid_payroll_month");
    return PayrollMonth.from(Number(m[1]), Number(m[2]));
  }
  static from(year: number, month: number): PayrollMonth {
    return new PayrollMonth(
      requireInteger(year, "payroll_month", 1000, 9999),
      requireInteger(month, "payroll_month", 1, 12),
    );
  }
  /** その日を含む月度 */
  static containing(date: CalendarDate, closingDay: ClosingDay): PayrollMonth {
    const { year: y, month: m, day: d } = parseLocalDate(date.value);
    if (closingDay.value === 0 || d <= closingDay.value) return PayrollMonth.from(y, m);
    return m === 12 ? PayrollMonth.from(y + 1, 1) : PayrollMonth.from(y, m + 1);
  }
  period(closingDay: ClosingDay): { start: CalendarDate; end: CalendarDate } {
    const p = periodOf(this.year, this.month, closingDay.value);
    return { start: CalendarDate.of(p.start), end: CalendarDate.of(p.end) };
  }
  contains(date: CalendarDate, closingDay: ClosingDay): boolean {
    return PayrollMonth.containing(date, closingDay).equals(this);
  }
  get value(): string {
    return `${this.year}-${String(this.month).padStart(2, "0")}`;
  }
  equals(other: PayrollMonth): boolean {
    return other.year === this.year && other.month === this.month;
  }
  toJSON(): string {
    return this.value;
  }
}

/** 有給の日数(0.5 日刻み、0.5〜上限) */
export class LeaveDays {
  private constructor(readonly value: number) {}
  static of(value: number): LeaveDays {
    if (
      !Number.isFinite(value) ||
      value <= 0 ||
      value > ATTENDANCE_LIMITS.leaveGrantDays.max ||
      !Number.isInteger(value * 2)
    )
      throw new ValidationError("invalid_leave_days");
    return new LeaveDays(value);
  }
  equals(other: LeaveDays): boolean {
    return other.value === this.value;
  }
  toJSON(): number {
    return this.value;
  }
}

/** 時間単位の有給の時間数(整数) */
export class LeaveHours {
  private constructor(readonly value: number) {}
  static of(value: number): LeaveHours {
    const { min, max } = ATTENDANCE_LIMITS.leaveHours;
    return new LeaveHours(requireInteger(value, "leave_hours", min, max));
  }
  equals(other: LeaveHours): boolean {
    return other.value === this.value;
  }
  toJSON(): number {
    return this.value;
  }
}

/** 週の所定労働日数(比例付与の区分の判定に使う) */
export class WeeklyWorkdays {
  private constructor(readonly value: number) {}
  static of(value: number): WeeklyWorkdays {
    return new WeeklyWorkdays(requireInteger(value, "weekly_workdays", 1, 7));
  }
  equals(other: WeeklyWorkdays): boolean {
    return other.value === this.value;
  }
  toJSON(): number {
    return this.value;
  }
}

/** 出勤率(分子 / 分母。付与の判定の参考値として付与に残す) */
export class AttendanceRatio {
  private constructor(
    readonly attended: number,
    readonly workdays: number,
  ) {}
  static of(attended: number, workdays: number): AttendanceRatio {
    const w = requireInteger(workdays, "attendance_workdays", 0, 400);
    return new AttendanceRatio(requireInteger(attended, "attendance_attended", 0, w), w);
  }
  /** 分母が 0 なら null */
  get rate(): number | null {
    return this.workdays === 0 ? null : this.attended / this.workdays;
  }
  equals(other: AttendanceRatio): boolean {
    return other.attended === this.attended && other.workdays === this.workdays;
  }
  toJSON(): { attended: number; workdays: number } {
    return { attended: this.attended, workdays: this.workdays };
  }
}

/** 付与日の決め方。hire_date は雇入れ日から、fixed_date は毎年の基準日(MM-DD)に揃える */
export class LeaveGrantMethod {
  private constructor(
    readonly kind: "hire_date" | "fixed_date",
    readonly monthDay: string | null,
  ) {}
  static hireDate(): LeaveGrantMethod {
    return new LeaveGrantMethod("hire_date", null);
  }
  static fixedDate(monthDay: string): LeaveGrantMethod {
    // うるう年の 2月29日は毎年は来ないので選べない
    if (!/^\d{2}-\d{2}$/.test(monthDay) || monthDay === "02-29" || !isValidLocalDate(`2001-${monthDay}`))
      throw new ValidationError("invalid_leave_grant_month_day");
    return new LeaveGrantMethod("fixed_date", monthDay);
  }
  get engine(): { kind: "hire_date" } | { kind: "fixed_date"; monthDay: string } {
    return this.kind === "hire_date" ? { kind: "hire_date" } : { kind: "fixed_date", monthDay: this.monthDay! };
  }
  equals(other: LeaveGrantMethod): boolean {
    return other.kind === this.kind && other.monthDay === this.monthDay;
  }
  toJSON(): string {
    return this.kind === "hire_date" ? "hire_date" : `fixed_date:${this.monthDay}`;
  }
}

/** 打刻した位置(緯度・経度) */
export class GeoPoint {
  private constructor(
    readonly lat: number,
    readonly lng: number,
  ) {}
  static of(lat: number, lng: number): GeoPoint {
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180)
      throw new ValidationError("invalid_geo_point");
    return new GeoPoint(lat, lng);
  }
  equals(other: GeoPoint): boolean {
    return other.lat === this.lat && other.lng === this.lng;
  }
  toJSON(): { lat: number; lng: number } {
    return { lat: this.lat, lng: this.lng };
  }
}

/** 承認の段数 */
export class ApprovalSteps {
  private constructor(readonly value: number) {}
  static of(value: number): ApprovalSteps {
    const { min, max } = ATTENDANCE_LIMITS.approvalSteps;
    return new ApprovalSteps(requireInteger(value, "approval_steps", min, max));
  }
  equals(other: ApprovalSteps): boolean {
    return other.value === this.value;
  }
  toJSON(): number {
    return this.value;
  }
}

/** フレックスタイム制の清算期間の月数 */
export class SettlementMonths {
  private constructor(readonly value: number) {}
  static of(value: number): SettlementMonths {
    const { min, max } = ATTENDANCE_LIMITS.flexSettlementMonths;
    return new SettlementMonths(requireInteger(value, "settlement_months", min, max));
  }
  equals(other: SettlementMonths): boolean {
    return other.value === this.value;
  }
  toJSON(): number {
    return this.value;
  }
}

/** 取得確保義務の日数。0 を許し、半日まで正確に保持する。 */
export class LeaveDayCount {
  private constructor(readonly value: number) {}
  static of(value: number): LeaveDayCount {
    requireInteger(value * 2, "leave_day_count", 0, ATTENDANCE_LIMITS.leaveObligationDays.max * 2);
    return new LeaveDayCount(value);
  }
}
