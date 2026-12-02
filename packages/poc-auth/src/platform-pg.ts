import { bigint, index, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";

/**
 * 共通基盤の表(PoC)。Better Auth の user とは分ける。
 * - tenants: 会社
 * - employees: 従業員(業務上の人)。ログインしない従業員もいる
 * - memberships: ユーザー(ログインする人)とテナントの結び付き。社労士などの外部ユーザーは複数のテナントに属せる
 * - invitations: 招待。招待の無いメールアドレスではユーザーを作れない
 */
export const tenants = pgTable("tenants", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
});

export const employees = pgTable("employees", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id")
    .notNull()
    .references(() => tenants.id),
  name: text("name").notNull(),
});

export const memberships = pgTable(
  "memberships",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    userId: text("user_id").notNull(),
    kind: text("kind", { enum: ["employee", "external"] }).notNull(),
    employeeId: text("employee_id").references(() => employees.id),
    roles: text("roles").notNull(),
  },
  (t) => [uniqueIndex("memberships_tenant_user").on(t.tenantId, t.userId), index("memberships_user").on(t.userId)],
);

export const invitations = pgTable(
  "invitations",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    email: text("email").notNull(),
    kind: text("kind", { enum: ["employee", "external", "bootstrap_admin"] }).notNull(),
    employeeId: text("employee_id").references(() => employees.id),
    roles: text("roles").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    acceptedAt: bigint("accepted_at", { mode: "number" }),
  },
  (t) => [index("invitations_email").on(t.email)],
);
