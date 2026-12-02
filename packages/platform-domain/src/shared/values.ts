import { addDays, isValidLocalDate, type LocalDate, type Weekday, weekday } from "@kumibase/datetime";

import { ValidationError } from "./errors.ts";
import { sha256Hex } from "./sha256.ts";

/**
 * 値オブジェクト。
 * - 不変。生成は静的メソッド(of / generate など)だけで行い、そこで不変条件を確かめる
 * - 等しさは値で比べる(equals)
 * - DB の型・文字列の表現から独立している。永続化の形への変換はインフラ層が行う
 */

/**
 * 上限・下限。画面の入力欄(maxLength など)もここを参照する。
 * 文字数はコードポイントで数える(絵文字や結合しない漢字の異体字を1文字と数える)。
 */
export const LIMITS = {
  tenantName: { max: 100 },
  notificationCategory: { max: 64 },
  notificationDedupeKey: { max: 200 },
  roleName: { max: 64 },
  roleGrants: { max: 100 },
  retentionYears: { max: 100 },
  personName: { max: 100 },
  personNameKana: { max: 100 },
  employeeCode: { max: 32 },
  /** RFC 5321: アドレス全体 254、@ の前 64 */
  email: { max: 254, localPartMax: 64 },
  /** NIST SP 800-63B の考え方に合わせ、長いパスフレーズを許す。上限はハッシュの計算量を抑えるため */
  password: { min: 12, max: 128 },
  setupToken: { min: 16, max: 256 },
  workplaceName: { max: 100 },
  departmentName: { max: 100 },
  jobTitle: { max: 100 },
  /** 住所。都道府県から建物名・部屋番号まで */
  address: { max: 300 },
  retireReason: { max: 200 },
  /** IANA のタイムゾーン名("Asia/Tokyo" など) */
  timeZone: { max: 64 },
  /** 部署の木の深さ */
  departmentDepth: { max: 10 },
  /** 履歴(版)の件数。1人・1設定あたり */
  historyEntries: { max: 1000 },
} as const;

/** コードポイントで数えた文字数 */
export function characterCount(value: string): number {
  let n = 0;
  for (const _ of value) n++;
  return n;
}

/** 文字列の値オブジェクトの基底。他のモジュールの値オブジェクトもこれを継承する */
export abstract class StringValue {
  protected constructor(readonly value: string) {}

  equals(other: StringValue): boolean {
    return other.constructor === this.constructor && other.value === this.value;
  }

  toString(): string {
    return this.value;
  }

  toJSON(): string {
    return this.value;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// 制御文字(改行を含む)。氏名などの表示用の文字列には入れさせない
// oxlint-disable-next-line no-control-regex -- 制御文字の検出が目的
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** UUID を検証し、小文字に正規化する。field はエラーのコード(invalid_<field>)に使う */
export function requireUuid(value: string, field: string): string {
  const v = value.trim().toLowerCase();
  if (!UUID.test(v)) throw new ValidationError(`invalid_${field}`, `${field} must be a UUID`);
  return v;
}

/** 表示用の文字列を検証する: 前後の空白を除き NFC に正規化、1〜max 文字(コードポイント)、制御文字なし */
export function requireText(value: string, field: string, max: number): string {
  const v = value.trim().normalize("NFC");
  if (v.length === 0) throw new ValidationError(`${field}_required`);
  if (characterCount(v) > max)
    throw new ValidationError(`${field}_too_long`, `${field} must be at most ${max} characters`);
  if (CONTROL.test(v)) throw new ValidationError(`invalid_${field}`, `${field} must not contain control characters`);
  return v;
}

/** 決められた値のどれかであることを検証する(区分の値オブジェクト用) */
export function requireOneOf<const T extends readonly string[]>(values: T, value: string, field: string): T[number] {
  const found = values.find((v) => v === value);
  if (found === undefined) throw new ValidationError(`invalid_${field}`);
  return found;
}

/** 範囲内の整数であることを検証する */
export function requireInteger(value: number, field: string, min: number, max: number): number {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw new ValidationError(`invalid_${field}`, `${field} must be an integer in [${min}, ${max}]`);
  return value;
}

/* ---------- 識別子 ---------- */

export class TenantId extends StringValue {
  declare private readonly brand: "TenantId";
  static of(value: string): TenantId {
    return new TenantId(requireUuid(value, "tenant_id"));
  }
}

/** 認証のユーザー(ログインする人)の ID。従業員の ID とは別のもの */
export class UserId extends StringValue {
  declare private readonly brand: "UserId";
  static of(value: string): UserId {
    return new UserId(requireUuid(value, "user_id"));
  }
}

export class EmployeeId extends StringValue {
  declare private readonly brand: "EmployeeId";
  static of(value: string): EmployeeId {
    return new EmployeeId(requireUuid(value, "employee_id"));
  }
}

export class MembershipId extends StringValue {
  declare private readonly brand: "MembershipId";
  static of(value: string): MembershipId {
    return new MembershipId(requireUuid(value, "membership_id"));
  }
}

export class InvitationId extends StringValue {
  declare private readonly brand: "InvitationId";
  static of(value: string): InvitationId {
    return new InvitationId(requireUuid(value, "invitation_id"));
  }
}

/* ---------- 文字列の値 ---------- */

/** メールアドレス。前後の空白を除き、小文字に正規化して比べる */
export class EmailAddress extends StringValue {
  declare private readonly brand: "EmailAddress";
  static of(value: string): EmailAddress {
    const v = value.trim().toLowerCase();
    const at = v.lastIndexOf("@");
    if (
      v.length > LIMITS.email.max ||
      at < 1 ||
      at > LIMITS.email.localPartMax ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ||
      CONTROL.test(v)
    ) {
      throw new ValidationError("invalid_email");
    }
    return new EmailAddress(v);
  }
}

export class TenantName extends StringValue {
  declare private readonly brand: "TenantName";
  static of(value: string): TenantName {
    return new TenantName(requireText(value, "tenant_name", LIMITS.tenantName.max));
  }
}

/** 氏名 */
export class PersonName extends StringValue {
  declare private readonly brand: "PersonName";
  static of(value: string): PersonName {
    return new PersonName(requireText(value, "name", LIMITS.personName.max));
  }
}

/** 氏名のカナ(全角カタカナと空白) */
export class PersonNameKana extends StringValue {
  declare private readonly brand: "PersonNameKana";
  static of(value: string): PersonNameKana {
    const v = requireText(value, "name_kana", LIMITS.personNameKana.max).replace(/\s+/g, " ");
    if (!/^[ァ-ヶー・ ]+$/.test(v)) {
      throw new ValidationError("invalid_name_kana", "name_kana must be full-width katakana");
    }
    return new PersonNameKana(v);
  }
}

/** 社員番号。テナントの中で一意(一意性はリポジトリの実装が保証する) */
export class EmployeeCode extends StringValue {
  declare private readonly brand: "EmployeeCode";
  static of(value: string): EmployeeCode {
    const v = value.trim();
    if (!new RegExp(`^[0-9A-Za-z._-]{1,${LIMITS.employeeCode.max}}$`).test(v)) {
      throw new ValidationError(
        "invalid_employee_code",
        `employee_code must be 1-${LIMITS.employeeCode.max} characters of [0-9A-Za-z._-]`,
      );
    }
    return new EmployeeCode(v);
  }
}

/** 暦日(タイムゾーンを持たない日付) */
export class CalendarDate extends StringValue {
  declare private readonly brand: "CalendarDate";
  static of(value: string): CalendarDate {
    if (!isValidLocalDate(value)) throw new ValidationError("invalid_date", "date must be YYYY-MM-DD");
    return new CalendarDate(value);
  }
  get localDate(): LocalDate {
    return this.value;
  }
  isAfter(other: CalendarDate): boolean {
    return this.value > other.value;
  }
  isBefore(other: CalendarDate): boolean {
    return this.value < other.value;
  }
  /** 並べ替え用(this が前なら負) */
  compareTo(other: CalendarDate): number {
    return this.value < other.value ? -1 : this.value > other.value ? 1 : 0;
  }
  plusDays(days: number): CalendarDate {
    return CalendarDate.of(addDays(this.value, days));
  }
  get weekday(): Weekday {
    return weekday(this.value);
  }
}

export class WorkplaceId extends StringValue {
  declare private readonly brand: "WorkplaceId";
  static of(value: string): WorkplaceId {
    return new WorkplaceId(requireUuid(value, "workplace_id"));
  }
}

export class DepartmentId extends StringValue {
  declare private readonly brand: "DepartmentId";
  static of(value: string): DepartmentId {
    return new DepartmentId(requireUuid(value, "department_id"));
  }
}

/** 事業場の名前 */
export class WorkplaceName extends StringValue {
  declare private readonly brand: "WorkplaceName";
  static of(value: string): WorkplaceName {
    return new WorkplaceName(requireText(value, "workplace_name", LIMITS.workplaceName.max));
  }
}

export class DepartmentName extends StringValue {
  declare private readonly brand: "DepartmentName";
  static of(value: string): DepartmentName {
    return new DepartmentName(requireText(value, "department_name", LIMITS.departmentName.max));
  }
}

/** 職名(労働者名簿の「従事する業務の種類」にも使う) */
export class JobTitle extends StringValue {
  declare private readonly brand: "JobTitle";
  static of(value: string): JobTitle {
    return new JobTitle(requireText(value, "job_title", LIMITS.jobTitle.max));
  }
}

/** 住所(労働者名簿) */
export class PostalAddress extends StringValue {
  declare private readonly brand: "PostalAddress";
  static of(value: string): PostalAddress {
    return new PostalAddress(requireText(value, "address", LIMITS.address.max));
  }
}

/** 退職の事由(労働者名簿。解雇の場合はその理由を含む。労基則53条1項9号) */
export class RetireReason extends StringValue {
  declare private readonly brand: "RetireReason";
  static of(value: string): RetireReason {
    return new RetireReason(requireText(value, "retire_reason", LIMITS.retireReason.max));
  }
}

const TIME_ZONE = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;

/** タイムゾーン(IANA の名前)。実行環境が知っている名前に限る */
export class TimeZone extends StringValue {
  declare private readonly brand: "TimeZone";
  static of(value: string): TimeZone {
    const v = value.trim();
    if (v.length > LIMITS.timeZone.max || !TIME_ZONE.test(v)) throw new ValidationError("invalid_time_zone");
    try {
      new Intl.DateTimeFormat("en", { timeZone: v }).format(0);
    } catch {
      throw new ValidationError("invalid_time_zone");
    }
    return new TimeZone(v);
  }
  static tokyo(): TimeZone {
    return TimeZone.of("Asia/Tokyo");
  }
}

/** 雇用形態 */
export class EmploymentType {
  static readonly VALUES = ["regular", "fixed_term", "part_time", "other"] as const;
  private constructor(readonly value: (typeof EmploymentType.VALUES)[number]) {}
  static of(value: string): EmploymentType {
    return new EmploymentType(requireOneOf(EmploymentType.VALUES, value, "employment_type"));
  }
  equals(other: EmploymentType): boolean {
    return other.value === this.value;
  }
  toJSON(): string {
    return this.value;
  }
}

/** 性別(労働者名簿の記載事項。労基則53条1項) */
export class Gender {
  static readonly VALUES = ["female", "male", "unspecified"] as const;
  private constructor(readonly value: (typeof Gender.VALUES)[number]) {}
  static of(value: string): Gender {
    return new Gender(requireOneOf(Gender.VALUES, value, "gender"));
  }
  equals(other: Gender): boolean {
    return other.value === this.value;
  }
  toJSON(): string {
    return this.value;
  }
}

/* ---------- 秘密の値 ---------- */

const BASE64URL_32_BYTES = /^[A-Za-z0-9_-]{43}$/;

/** 乱数のバイト列の base64url(パディングなし)。既定 32 バイト = 43 文字 */
export function randomBase64Url(bytes = 32): string {
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...buf))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/** 招待のトークン(生)。32 バイトの乱数の base64url。保存せず、リンクで本人に渡すだけ */
export class InvitationToken extends StringValue {
  declare private readonly brand: "InvitationToken";
  static generate(): InvitationToken {
    return new InvitationToken(randomBase64Url());
  }
  /** 形式が違えば null(招待の有無を区別させないため、呼び出し側は「無効な招待」と同じに扱う) */
  static parse(value: string): InvitationToken | null {
    return BASE64URL_32_BYTES.test(value) ? new InvitationToken(value) : null;
  }
  override toJSON(): string {
    // 誤ってログ・応答に出さない
    return "[InvitationToken]";
  }
}

/** 初期登録のトークン(生)。運用者が環境変数で決めるか、起動時に生成してログに出す(ADR-0008) */
export class SetupToken extends StringValue {
  declare private readonly brand: "SetupToken";
  static generate(): SetupToken {
    return new SetupToken(randomBase64Url());
  }
  static of(value: string): SetupToken {
    const n = characterCount(value);
    if (n < LIMITS.setupToken.min || n > LIMITS.setupToken.max || /\s/.test(value) || CONTROL.test(value)) {
      throw new ValidationError("invalid_setup_token");
    }
    return new SetupToken(value);
  }
  override toJSON(): string {
    return "[SetupToken]";
  }
}

/**
 * パスワード(生)。長さだけを確かめ、正規化はしない(入力したとおりの文字列で照合するため)。
 * ハッシュ化と保存は認証の境界が行い、ドメインには残さない。
 */
export class Password extends StringValue {
  declare private readonly brand: "Password";
  static of(value: string): Password {
    const n = characterCount(value);
    if (n < LIMITS.password.min)
      throw new ValidationError("weak_password", `password must be at least ${LIMITS.password.min} characters`);
    if (n > LIMITS.password.max)
      throw new ValidationError("password_too_long", `password must be at most ${LIMITS.password.max} characters`);
    return new Password(value);
  }
  override toString(): string {
    return "[Password]";
  }
  override toJSON(): string {
    return "[Password]";
  }
}

/** トークンの SHA-256(16進)。生のトークンの代わりに保存し、照合に使う */
export class TokenHash extends StringValue {
  declare private readonly brand: "TokenHash";
  static of(value: string): TokenHash {
    if (!/^[0-9a-f]{64}$/.test(value)) throw new ValidationError("invalid_token_hash");
    return new TokenHash(value);
  }
  static async digest(token: InvitationToken | SetupToken): Promise<TokenHash> {
    return new TokenHash(await sha256Hex(token.value));
  }
}

/* ---------- 数の値 ---------- */

/** 楽観ロックの版 */
export class Version {
  private constructor(readonly value: number) {}
  static initial(): Version {
    return new Version(1);
  }
  static of(value: number): Version {
    if (!Number.isSafeInteger(value) || value < 1) throw new ValidationError("invalid_version");
    return new Version(value);
  }
  next(): Version {
    return new Version(this.value + 1);
  }
  equals(other: Version): boolean {
    return other.value === this.value;
  }
  toJSON(): number {
    return this.value;
  }
}

/** 1970-01-01 から 9999-12-31 までの瞬間(エポック秒) */
const MAX_EPOCH_SECONDS = 253_402_300_799;

/** 瞬間(UTC のエポック秒。整数) */
export class Timestamp {
  private constructor(readonly value: number) {}
  static of(epochSeconds: number): Timestamp {
    if (!Number.isSafeInteger(epochSeconds) || epochSeconds < 0 || epochSeconds > MAX_EPOCH_SECONDS) {
      throw new ValidationError("invalid_timestamp");
    }
    return new Timestamp(epochSeconds);
  }
  plusSeconds(seconds: number): Timestamp {
    return Timestamp.of(this.value + seconds);
  }
  isBefore(other: Timestamp): boolean {
    return this.value < other.value;
  }
  equals(other: Timestamp): boolean {
    return other.value === this.value;
  }
  toJSON(): number {
    return this.value;
  }
}

/** 期間(秒。正の整数) */
export class Duration {
  private constructor(readonly seconds: number) {}
  static ofSeconds(seconds: number): Duration {
    if (!Number.isSafeInteger(seconds) || seconds <= 0) throw new ValidationError("invalid_duration");
    return new Duration(seconds);
  }
  static ofDays(days: number): Duration {
    return Duration.ofSeconds(days * 86_400);
  }
  equals(other: Duration): boolean {
    return other.seconds === this.seconds;
  }
}

/* ---------- 区分の値 ---------- */

/** 事業の規模(中小事業主か)。法令の猶予措置の判定に使う */
export class EnterpriseSize {
  static readonly VALUES = ["sme", "large"] as const;
  private constructor(readonly value: (typeof EnterpriseSize.VALUES)[number]) {}
  static of(value: string): EnterpriseSize {
    const v = EnterpriseSize.VALUES.find((x) => x === value);
    if (!v) throw new ValidationError("invalid_enterprise_size");
    return new EnterpriseSize(v);
  }
  static sme(): EnterpriseSize {
    return new EnterpriseSize("sme");
  }
  get isSme(): boolean {
    return this.value === "sme";
  }
  equals(other: EnterpriseSize): boolean {
    return other.value === this.value;
  }
  toJSON(): string {
    return this.value;
  }
}

/** 所属の種類。external は社労士など、従業員でない外部の利用者 */
export class MembershipKind {
  static readonly VALUES = ["employee", "external"] as const;
  private constructor(readonly value: (typeof MembershipKind.VALUES)[number]) {}
  static of(value: string): MembershipKind {
    const v = MembershipKind.VALUES.find((x) => x === value);
    if (!v) throw new ValidationError("invalid_membership_kind");
    return new MembershipKind(v);
  }
  get isExternal(): boolean {
    return this.value === "external";
  }
  equals(other: MembershipKind): boolean {
    return other.value === this.value;
  }
  toJSON(): string {
    return this.value;
  }
}

/** 招待の種類。bootstrap_admin は初期登録で作る、最初の管理者の招待(ADR-0008) */
export class InvitationKind {
  static readonly VALUES = ["employee", "external", "bootstrap_admin"] as const;
  private constructor(readonly value: (typeof InvitationKind.VALUES)[number]) {}
  static of(value: string): InvitationKind {
    const v = InvitationKind.VALUES.find((x) => x === value);
    if (!v) throw new ValidationError("invalid_invitation_kind");
    return new InvitationKind(v);
  }
  /** 受諾したときに生まれる所属の種類 */
  toMembershipKind(): MembershipKind {
    return MembershipKind.of(this.value === "external" ? "external" : "employee");
  }
  equals(other: InvitationKind): boolean {
    return other.value === this.value;
  }
  toJSON(): string {
    return this.value;
  }
}

/* ---------- 監査ログの値 ---------- */

/** SHA-256 の16進(監査ログのチェーンのハッシュ) */
export class Sha256Hex extends StringValue {
  declare private readonly brand: "Sha256Hex";
  static readonly GENESIS = new Sha256Hex("0".repeat(64));
  static of(value: string): Sha256Hex {
    if (!/^[0-9a-f]{64}$/.test(value)) throw new ValidationError("invalid_sha256");
    return new Sha256Hex(value);
  }
}

/** 監査記録の連番(追記された順。DB が採番する) */
export class AuditRecordId {
  private constructor(readonly value: number) {}
  static of(value: number): AuditRecordId {
    if (!Number.isSafeInteger(value) || value < 1) throw new ValidationError("invalid_audit_record_id");
    return new AuditRecordId(value);
  }
  equals(other: AuditRecordId): boolean {
    return other.value === this.value;
  }
}

/** チェーンの中の位置(1 から。先頭の 0 は「まだ何も封印していない」) */
export class ChainSequence {
  private constructor(readonly value: number) {}
  static of(value: number): ChainSequence {
    if (!Number.isSafeInteger(value) || value < 0) throw new ValidationError("invalid_chain_sequence");
    return new ChainSequence(value);
  }
  static start(): ChainSequence {
    return new ChainSequence(0);
  }
  next(): ChainSequence {
    return new ChainSequence(this.value + 1);
  }
  equals(other: ChainSequence): boolean {
    return other.value === this.value;
  }
}

/** 操作の種類(ドメインイベントの種類)。"employee.register" のように、小文字の英字と . _ で書く */
export class AuditAction extends StringValue {
  declare private readonly brand: "AuditAction";
  static readonly MAX = 64;
  static of(value: string): AuditAction {
    if (value.length > AuditAction.MAX || !/^[a-z][a-z_]*(\.[a-z][a-z_]*)+$/.test(value)) {
      throw new ValidationError("invalid_audit_action");
    }
    return new AuditAction(value);
  }
}

/** 操作の対象。"employee:<UUID>" のように、種類と ID で書く(氏名などは入れない) */
export class AuditSubject extends StringValue {
  declare private readonly brand: "AuditSubject";
  static readonly MAX = 100;
  static of(value: string): AuditSubject {
    if (value.length > AuditSubject.MAX || !/^[a-z][a-z_]*:[0-9a-f-]{36}$/.test(value)) {
      throw new ValidationError("invalid_audit_subject");
    }
    return new AuditSubject(value);
  }
  static ref(kind: string, id: { value: string }): AuditSubject {
    return AuditSubject.of(`${kind}:${id.value}`);
  }
}

type AuditDataValue = string | number | boolean | null | string[];

/**
 * 監査記録の付帯情報。フラットな JSON のオブジェクトで、値は文字列・数・真偽・null・文字列の配列だけ。
 * 個人を特定できる情報を入れない。大きさは JSON で 2 KiB まで
 */
export class AuditData {
  static readonly MAX_BYTES = 2048;
  private constructor(readonly value: Readonly<Record<string, AuditDataValue>>) {}
  static of(value: unknown): AuditData {
    if (typeof value !== "object" || value === null || Array.isArray(value))
      throw new ValidationError("invalid_audit_data");
    const out: Record<string, AuditDataValue> = {};
    for (const [k, v] of Object.entries(value)) {
      if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(k)) throw new ValidationError("invalid_audit_data");
      if (
        v === null ||
        typeof v === "string" ||
        typeof v === "boolean" ||
        (typeof v === "number" && Number.isFinite(v))
      )
        out[k] = v;
      else if (Array.isArray(v) && v.every((x) => typeof x === "string")) out[k] = [...v];
      else throw new ValidationError("invalid_audit_data");
    }
    if (new TextEncoder().encode(JSON.stringify(out)).length > AuditData.MAX_BYTES)
      throw new ValidationError("audit_data_too_large");
    return new AuditData(out);
  }
  toJSON(): Readonly<Record<string, AuditDataValue>> {
    return this.value;
  }
}
