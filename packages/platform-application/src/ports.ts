import type { Instant } from "@kumibase/datetime";
import type {
  TokenHash,
  AuditRepository,
  UserId,
  Sha256Hex,
  Timestamp,
  TenantId,
  WorkplaceRepository,
  DepartmentRepository,
  EmploymentHistoryRepository,
  PersonnelRecordRepository,
  EmployeeRepository,
  InvitationRepository,
  MembershipRepository,
  TenantRepository,
} from "@kumibase/platform-domain";

import type { IntegrationRepository } from "./integration-ports.ts";

/**
 * アプリケーション層のポート。実装はインフラ層(DB・認証・メール)が持ち、apps の composition root で差し込む。
 */

/**
 * 作業単位(ADR-0005)。リポジトリの変更(add・update など)を積み、commit で原子的に確定する。
 * 1つの作業単位で変更できるのは1つのテナントのデータだけ。
 * 前提条件(楽観ロックの版・一意制約・二重の受諾)が崩れていれば、何も書かずに ConflictError を投げる。
 */
export interface UnitOfWork {
  readonly integrations: IntegrationRepository;
  readonly tenants: TenantRepository;
  readonly employees: EmployeeRepository;
  readonly memberships: MembershipRepository;
  readonly invitations: InvitationRepository;
  readonly audit: AuditRepository;
  readonly revision: DataRevisionRepository;
  readonly idempotency: IdempotencyRepository;
  readonly workplaces: WorkplaceRepository;
  readonly departments: DepartmentRepository;
  readonly employmentHistories: EmploymentHistoryRepository;
  readonly personnelRecords: PersonnelRecordRepository;
  commit(): Promise<void>;
}

export interface UnitOfWorkFactory {
  begin(): UnitOfWork;
}

export interface Clock {
  /** いまの瞬間(エポック秒) */
  now(): Instant;
}

export interface IdGenerator {
  /** UUID を作る */
  next(): string;
}

export type MailMessage = { to: string; subject: string; text: string };

export interface MailSender {
  readonly configured?: boolean;
  send(message: MailMessage): Promise<void>;
}

/** 認証の境界(ADR-0012)。Better Auth などの実装を差し込む */
export interface AuthGateway {
  /** パスワードでログインするユーザーを作る。既にあれば ConflictError("account_exists") */
  createPasswordUser(input: { email: string; name: string; password: string }): Promise<{ userId: string }>;
  /** 認証アカウントの表示名/宛先のみ。membershipで対象範囲を検査した後に呼ぶ。 */
  lookupUser?(userId: string): Promise<{ name: string; email: string } | null>;
}

/** 認証の境界から受け取る、ログイン中のユーザー */
export type AuthenticatedUser = { userId: string; email: string };

export type PlatformConfig = {
  /** 招待のリンクなどに使う公開 URL */
  baseUrl: string;
  /** single: 1社1インスタンス(SQLite・D1・セルフホスト)/ multi: 複数テナント(ADR-0011) */
  tenancy: "single" | "multi";
  /** 初期登録のトークンの SHA-256。初期登録が済んでいれば null(ADR-0008) */
  setupTokenHash: string | null;
  /** 招待の有効期間(秒)。既定 7 日 */
  invitationTtlSeconds?: number;
};

export interface TokenHashVerifier {
  matches(expected: TokenHash, supplied: TokenHash): boolean;
}

export type PlatformDeps = {
  tokenHashes: TokenHashVerifier;
  time?: CivilTime;
  uow: UnitOfWorkFactory;
  auth: AuthGateway;
  mail: MailSender;
  clock: Clock;
  ids: IdGenerator;
  config: PlatformConfig;
};

/** 再送の記録。業務の集約ではなく、同じ作業単位に含める技術的なメタデータ。 */
export type IdempotencyRecord = {
  key: string;
  userId: UserId;
  requestHash: Sha256Hex;
  response: string;
  createdAt: Timestamp;
};
export interface IdempotencyRepository {
  find(tenantId: TenantId, userId: UserId, key: string): Promise<IdempotencyRecord | null>;
  add(tenantId: TenantId, record: IdempotencyRecord): void;
}

export interface CivilTime {
  dateAt(instant: number, timeZone: string): string;
  offsetAt(instant: number, timeZone: string): number;
}

/** 計算の入力世代。監査の封印だけでは進まず、業務commitごとに進む。 */
export interface DataRevisionRepository {
  read(tenantId: TenantId): Promise<number>;
  /** 同じcommitの業務変更/締めが、読み取った世代に基づくことを保証する。 */
  expect(tenantId: TenantId, revision: number): void;
}
