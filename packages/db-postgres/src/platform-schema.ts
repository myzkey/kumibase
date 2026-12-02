import { type SQL, sql } from "drizzle-orm";
import {
  bigint,
  foreignKey,
  check,
  index,
  integer,
  type PgColumn,
  pgTable,
  text,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * 共通基盤の表(PostgreSQL)。SQLite 版(@kumibase/db-sqlite)と表名・列名・意味・制約を揃える(ADR-0003)。
 * 瞬間はエポック秒の BIGINT、JSON は TEXT(3つの DB で同じ SQL を使うため)。
 *
 * 値オブジェクト(@kumibase/platform-domain)と同じ不変条件を CHECK 制約でも守る。アプリを通らない書き込み
 * (手で流した SQL・マイグレーションの誤り)で不正な値が入り、読み込めなくなるのを防ぐため。
 * 文字数は char_length()(コードポイント)で数える。
 */
const epoch = (name: string) => bigint(name, { mode: "number" });

const c = {
  len: (col: PgColumn, min: number, max: number): SQL =>
    sql`char_length(${col}) BETWEEN ${sql.raw(String(min))} AND ${sql.raw(String(max))}`,
  uuid: (col: PgColumn): SQL => sql`${col} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'`,
  hex64: (col: PgColumn): SQL => sql`${col} ~ '^[0-9a-f]{64}$'`,
  date: (col: PgColumn): SQL => sql`${col} ~ '^[0-9]{4}-[0-1][0-9]-[0-3][0-9]$'`,
  epoch: (col: PgColumn): SQL => sql`${col} BETWEEN 0 AND 253402300799`,
  jsonArray: (col: PgColumn): SQL => sql`${col} IS JSON ARRAY`,
  jsonObject: (col: PgColumn): SQL => sql`${col} IS JSON OBJECT`,
};
const orNull = (col: PgColumn, cond: SQL): SQL => sql`${col} IS NULL OR (${cond})`;

export const tenants = pgTable(
  "tenants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    enterpriseSize: text("enterprise_size").notNull(),
    createdAt: epoch("created_at").notNull(),
  },
  (t) => [
    check("tenants_id", c.uuid(t.id)),
    check("tenants_name", c.len(t.name, 1, 100)),
    check("tenants_enterprise_size", sql`${t.enterpriseSize} IN ('sme', 'large')`),
    check("tenants_created_at", c.epoch(t.createdAt)),
  ],
);

export const setupLock = pgTable(
  "setup_lock",
  {
    id: integer("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
  },
  (t) => [check("setup_lock_single_row", sql`${t.id} = 1`)],
);

export const employees = pgTable(
  "employees",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    employeeCode: text("employee_code").notNull(),
    name: text("name").notNull(),
    nameKana: text("name_kana"),
    hireDate: text("hire_date").notNull(),
    retireDate: text("retire_date"),
    version: integer("version").notNull(),
    createdAt: epoch("created_at").notNull(),
    updatedAt: epoch("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("employees_tenant_id").on(t.tenantId, t.id),
    uniqueIndex("employees_tenant_code").on(t.tenantId, t.employeeCode),
    check("employees_id", c.uuid(t.id)),
    check("employees_code", sql`${t.employeeCode} ~ '^[0-9A-Za-z._-]{1,32}$'`),
    check("employees_name", c.len(t.name, 1, 100)),
    check("employees_name_kana", orNull(t.nameKana, c.len(t.nameKana, 1, 100))),
    check("employees_hire_date", c.date(t.hireDate)),
    check(
      "employees_retire_date",
      orNull(t.retireDate, sql`${c.date(t.retireDate)} AND ${t.retireDate} >= ${t.hireDate}`),
    ),
    check("employees_version", sql`${t.version} >= 1`),
    check(
      "employees_timestamps",
      sql`${c.epoch(t.createdAt)} AND ${c.epoch(t.updatedAt)} AND ${t.updatedAt} >= ${t.createdAt}`,
    ),
  ],
);

export const memberships = pgTable(
  "memberships",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    // 認証のユーザーへの外部キーは張らない(ADR-0012)
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(),
    employeeId: text("employee_id"),
    roles: text("roles").notNull(),
    version: bigint("version", { mode: "number" }).notNull().default(1),
    suspendedAt: bigint("suspended_at", { mode: "number" }),
    createdAt: epoch("created_at").notNull(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    uniqueIndex("memberships_tenant_user").on(t.tenantId, t.userId),
    uniqueIndex("memberships_tenant_employee").on(t.tenantId, t.employeeId),
    index("memberships_user").on(t.userId),
    check("memberships_id", c.uuid(t.id)),
    check("memberships_user_id", c.uuid(t.userId)),
    check("memberships_kind", sql`${t.kind} IN ('employee', 'external')`),
    check("memberships_roles", sql`${c.jsonArray(t.roles)} AND char_length(${t.roles}) <= 200`),
    check("memberships_created_at", c.epoch(t.createdAt)),
  ],
);

export const invitations = pgTable(
  "invitations",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    email: text("email").notNull(),
    kind: text("kind").notNull(),
    employeeId: text("employee_id"),
    roles: text("roles").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: epoch("expires_at").notNull(),
    acceptedAt: epoch("accepted_at"),
    createdAt: epoch("created_at").notNull(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    index("invitations_email").on(t.email),
    check("invitations_id", c.uuid(t.id)),
    check(
      "invitations_email",
      sql`${c.len(t.email, 3, 254)} AND strpos(${t.email}, '@') BETWEEN 2 AND 65 AND ${t.email} = lower(${t.email})`,
    ),
    check("invitations_kind", sql`${t.kind} IN ('employee', 'external', 'bootstrap_admin')`),
    check("invitations_roles", sql`${c.jsonArray(t.roles)} AND char_length(${t.roles}) <= 200`),
    check("invitations_token_hash", c.hex64(t.tokenHash)),
    check(
      "invitations_times",
      sql`${c.epoch(t.createdAt)} AND ${c.epoch(t.expiresAt)} AND ${t.expiresAt} > ${t.createdAt}`,
    ),
    check(
      "invitations_accepted_at",
      orNull(t.acceptedAt, sql`${c.epoch(t.acceptedAt)} AND ${t.acceptedAt} >= ${t.createdAt}`),
    ),
  ],
);

export const auditHeads = pgTable(
  "audit_heads",
  {
    tenantId: text("tenant_id")
      .primaryKey()
      .references(() => tenants.id),
    seq: integer("seq").notNull(),
    hash: text("hash").notNull(),
  },
  (t) => [check("audit_heads_seq", sql`${t.seq} >= 0`), check("audit_heads_hash", c.hex64(t.hash))],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    occurredAt: epoch("occurred_at").notNull(),
    actorUserId: text("actor_user_id"),
    action: text("action").notNull(),
    subject: text("subject").notNull(),
    data: text("data").notNull(),
    seq: integer("seq"),
    prevHash: text("prev_hash"),
    hash: text("hash"),
  },
  (t) => [
    uniqueIndex("audit_events_tenant_seq").on(t.tenantId, t.seq),
    index("audit_events_unsealed").on(t.tenantId, t.hash),
    check("audit_events_occurred_at", c.epoch(t.occurredAt)),
    check("audit_events_actor", orNull(t.actorUserId, c.uuid(t.actorUserId))),
    check(
      "audit_events_action",
      sql`char_length(${t.action}) <= 64 AND ${t.action} ~ '^[a-z][a-z_]*(\\.[a-z][a-z_]*)+$'`,
    ),
    check(
      "audit_events_subject",
      sql`char_length(${t.subject}) <= 100 AND ${t.subject} ~ '^[a-z][a-z_]*:[0-9a-f-]{36}$'`,
    ),
    check("audit_events_data", sql`${c.jsonObject(t.data)} AND octet_length(${t.data}) <= 2048`),
    // 封印の列は、すべて埋まっているか、すべて空のどちらか。CHECK は結果が NULL(不明)でも合格になるので、
    // 「埋まっている」側は IS NOT NULL を明示する
    check(
      "audit_events_seal",
      sql`(${t.seq} IS NULL AND ${t.prevHash} IS NULL AND ${t.hash} IS NULL) OR (${t.seq} IS NOT NULL AND ${t.prevHash} IS NOT NULL AND ${t.hash} IS NOT NULL AND ${t.seq} >= 1 AND ${c.hex64(t.prevHash)} AND ${c.hex64(t.hash)})`,
    ),
  ],
);
