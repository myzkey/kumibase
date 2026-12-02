import { type SQL, sql } from "drizzle-orm";
import {
  foreignKey,
  check,
  index,
  integer,
  type SQLiteColumn,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/**
 * 共通基盤の表(SQLite・D1)。PostgreSQL 版(@kumibase/db-postgres)と表名・列名・意味・制約を揃える(ADR-0003)。
 * 型は3つの DB で共通の範囲: ID・文字列・日付は TEXT、瞬間はエポック秒の INTEGER、JSON は TEXT。
 *
 * 値オブジェクト(@kumibase/platform-domain)と同じ不変条件を CHECK 制約でも守る。アプリを通らない書き込み
 * (手で流した SQL・マイグレーションの誤り)で不正な値が入り、読み込めなくなるのを防ぐため。
 * 文字数は SQLite の length()(UTF-8 の文字数 = コードポイント)で数える。
 */
const c = {
  len: (col: SQLiteColumn, min: number, max: number): SQL =>
    sql`length(${col}) BETWEEN ${sql.raw(String(min))} AND ${sql.raw(String(max))}`,
  uuid: (col: SQLiteColumn): SQL => sql`length(${col}) = 36 AND ${col} NOT GLOB '*[^0-9a-f-]*'`,
  hex64: (col: SQLiteColumn): SQL => sql`length(${col}) = 64 AND ${col} NOT GLOB '*[^0-9a-f]*'`,
  date: (col: SQLiteColumn): SQL => sql`${col} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'`,
  epoch: (col: SQLiteColumn): SQL => sql`${col} BETWEEN 0 AND 253402300799`,
  jsonArray: (col: SQLiteColumn): SQL => sql`json_valid(${col}) AND json_type(${col}) = 'array'`,
  jsonObject: (col: SQLiteColumn): SQL => sql`json_valid(${col}) AND json_type(${col}) = 'object'`,
};
const orNull = (col: SQLiteColumn, cond: SQL): SQL => sql`${col} IS NULL OR (${cond})`;

export const tenants = sqliteTable(
  "tenants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    enterpriseSize: text("enterprise_size").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    check("tenants_id", c.uuid(t.id)),
    check("tenants_name", c.len(t.name, 1, 100)),
    check("tenants_enterprise_size", sql`${t.enterpriseSize} IN ('sme', 'large')`),
    check("tenants_created_at", c.epoch(t.createdAt)),
  ],
);

/** 初期登録の二重実行を防ぐ。主キーが 1 に固定された、1行しか入らない表 */
export const setupLock = sqliteTable(
  "setup_lock",
  {
    id: integer("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
  },
  (t) => [check("setup_lock_single_row", sql`${t.id} = 1`)],
);

export const employees = sqliteTable(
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
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [
    uniqueIndex("employees_tenant_id").on(t.tenantId, t.id),
    uniqueIndex("employees_tenant_code").on(t.tenantId, t.employeeCode),
    check("employees_id", c.uuid(t.id)),
    check("employees_code", sql`${c.len(t.employeeCode, 1, 32)} AND ${t.employeeCode} NOT GLOB '*[^0-9A-Za-z._-]*'`),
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

export const memberships = sqliteTable(
  "memberships",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    // 認証のユーザー(Better Auth の user)への外部キーは張らない。共通基盤のスキーマを認証ライブラリの表に
    // 縛らないため(ADR-0012)。ユーザーを削除したときの所属の片づけは、認証の境界のフックで行う
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(),
    employeeId: text("employee_id"),
    roles: text("roles").notNull(),
    version: integer("version").notNull().default(1),
    suspendedAt: integer("suspended_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    uniqueIndex("memberships_tenant_user").on(t.tenantId, t.userId),
    uniqueIndex("memberships_tenant_employee").on(t.tenantId, t.employeeId),
    index("memberships_user").on(t.userId),
    check("memberships_id", c.uuid(t.id)),
    check("memberships_user_id", c.uuid(t.userId)),
    check("memberships_kind", sql`${t.kind} IN ('employee', 'external')`),
    check("memberships_roles", sql`${c.jsonArray(t.roles)} AND length(${t.roles}) <= 200`),
    check("memberships_created_at", c.epoch(t.createdAt)),
  ],
);

export const invitations = sqliteTable(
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
    expiresAt: integer("expires_at").notNull(),
    acceptedAt: integer("accepted_at"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    index("invitations_email").on(t.email),
    check("invitations_id", c.uuid(t.id)),
    check(
      "invitations_email",
      sql`${c.len(t.email, 3, 254)} AND instr(${t.email}, '@') BETWEEN 2 AND 65 AND ${t.email} = lower(${t.email})`,
    ),
    check("invitations_kind", sql`${t.kind} IN ('employee', 'external', 'bootstrap_admin')`),
    check("invitations_roles", sql`${c.jsonArray(t.roles)} AND length(${t.roles}) <= 200`),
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

export const auditHeads = sqliteTable(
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

export const auditEvents = sqliteTable(
  "audit_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    occurredAt: integer("occurred_at").notNull(),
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
      sql`${c.len(t.action, 3, 64)} AND ${t.action} GLOB '[a-z]*.[a-z]*' AND ${t.action} NOT GLOB '*[^a-z._]*'`,
    ),
    check("audit_events_subject", sql`${c.len(t.subject, 3, 100)} AND ${t.subject} GLOB '[a-z]*:*'`),
    check("audit_events_data", sql`${c.jsonObject(t.data)} AND length(${t.data}) <= 2048`),
    // 封印の列は、すべて埋まっているか、すべて空のどちらか。CHECK は結果が NULL(不明)でも合格になるので、
    // 「埋まっている」側は IS NOT NULL を明示する
    check(
      "audit_events_seal",
      sql`(${t.seq} IS NULL AND ${t.prevHash} IS NULL AND ${t.hash} IS NULL) OR (${t.seq} IS NOT NULL AND ${t.prevHash} IS NOT NULL AND ${t.hash} IS NOT NULL AND ${t.seq} >= 1 AND ${c.hex64(t.prevHash)} AND ${c.hex64(t.hash)})`,
    ),
  ],
);

/** D1 の batch で前提条件が崩れたときに、CHECK 制約の違反で batch 全体を失敗させるための表(行は残さない) */
export const txGuard = sqliteTable("tx_guard", { ok: integer("ok").notNull() }, (t) => [
  check("tx_guard_ok", sql`${t.ok} = 1`),
]);
