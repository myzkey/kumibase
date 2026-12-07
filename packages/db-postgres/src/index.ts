import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  DATABASE_SCHEMA_VERSION,
  conflict,
  isUniqueViolation,
  type Row,
  type SqlExecutor,
  type SqlValue,
} from "@kumibase/db-sql";
import { ConflictError } from "@kumibase/platform-domain";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type pg from "pg";

export const MIGRATIONS_FOLDER = join(import.meta.dirname, "..", "migrations");

/** ? のプレースホルダを $1, $2 … に置き換える(リポジトリの SQL は文字列リテラルに ? を含まない) */
export function toPgPlaceholders(sql: string): string {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

/**
 * PostgreSQL の実行部(ADR-0004・0005)。
 * - テナントのデータは、リクエストごとのトランザクションの中で set_config('app.tenant_id', $1, true) を設定してから扱う。
 *   第3引数 true でトランザクション内に限るので、プールで接続が再利用されても文脈は残らない
 * - 変更行数が前提と違えば ROLLBACK して ConflictError
 */
export function pgExecutor(pool: pg.Pool): SqlExecutor {
  const run = async <T>(scope: { tenantId: string } | null, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (scope) await client.query("SELECT set_config('app.tenant_id', $1, true)", [scope.tenantId]);
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  };
  const query = (c: pg.PoolClient, sql: string, params: readonly SqlValue[]) =>
    c.query<Row>(toPgPlaceholders(sql), [...params]);

  return {
    read: (scope, sql, params) => run(scope, async (c) => (await query(c, sql, params)).rows),
    async commit(scope, statements) {
      try {
        await run(scope, async (c) => {
          for (const op of statements) {
            const r = await query(c, op.sql, op.params);
            if (op.expectChanges !== undefined && r.rowCount !== op.expectChanges) {
              throw conflict(`expected ${op.expectChanges} row(s), got ${r.rowCount}`);
            }
          }
        });
      } catch (e) {
        if (e instanceof ConflictError) throw e;
        if (isUniqueViolation(e)) throw conflict("unique constraint violated", e);
        throw e;
      }
    },
  };
}

/** マイグレーションを適用する。テーブルの所有者になるロール(マイグレーション用)で接続した pool を渡す */
export async function migratePostgres(pool: pg.Pool, folder: string = MIGRATIONS_FOLDER): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(1936419181,1)");
    const journal: unknown = JSON.parse(readFileSync(join(folder, "meta", "_journal.json"), "utf8"));
    if (!journal || typeof journal !== "object" || !("entries" in journal) || !Array.isArray(journal.entries))
      throw new Error("invalid migration journal");
    const latest = Math.max(
      0,
      ...journal.entries.map((e: unknown) => {
        if (!e || typeof e !== "object" || !("when" in e) || typeof e.when !== "number")
          throw new Error("invalid migration journal");
        return e.when;
      }),
    );
    const metadata = await client.query<{ name: string | null }>("SELECT to_regclass('public.schema_version') AS name");
    if (metadata.rows[0]?.name) {
      const version = await client.query<{ version: number }>("SELECT version FROM schema_version WHERE id=1");
      if ((version.rows[0]?.version ?? 0) > DATABASE_SCHEMA_VERSION)
        throw new Error("database_schema_newer_than_application");
    }
    const exists = await client.query<{ name: string | null }>(
      "SELECT to_regclass('drizzle.__drizzle_migrations') AS name",
    );
    if (exists.rows[0]?.name) {
      const result = await client.query<{ n: string | null }>(
        "SELECT max(created_at) AS n FROM drizzle.__drizzle_migrations",
      );
      if (Number(result.rows[0]?.n ?? 0) > latest) throw new Error("database_schema_newer_than_application");
    }
    await migrate(drizzle(client), { migrationsFolder: folder });
  } finally {
    await client.query("SELECT pg_advisory_unlock(1936419181,1)").catch(() => undefined);
    client.release();
  }
}

/** drizzle の DB(Better Auth の Drizzle アダプタに渡す) */
export function drizzlePostgres(pool: pg.Pool) {
  return drizzle(pool);
}

const IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * アプリが接続するロールに、必要な権限だけを与える(ADR-0004)。マイグレーション用のロールで実行する。
 * - スキーマへの CREATE は与えない。テーブルの所有者にもしない(RLS を外せないように)
 * - 監査イベントは追記と参照、封印の列の UPDATE だけ
 */
export async function grantAppRole(pool: pg.Pool, role: string): Promise<void> {
  if (!IDENTIFIER.test(role)) throw new Error(`invalid role name: ${role}`);
  const statements = [
    `GRANT USAGE ON SCHEMA public TO ${role}`,
    `GRANT SELECT ON schema_version TO ${role}`,
    // 認証の表(Better Auth)と、テナントにまたがる識別の表
    `GRANT SELECT, INSERT, UPDATE, DELETE ON "user", session, account, verification, two_factor, rate_limit TO ${role}`,
    `GRANT SELECT, INSERT, UPDATE ON tenants, setup_lock, memberships, invitations TO ${role}`,
    // テナントのデータ(RLS の対象)
    `GRANT SELECT, INSERT, UPDATE ON employees, audit_heads, data_revisions TO ${role}`,
    `GRANT SELECT, INSERT ON audit_events, idempotency_keys TO ${role}`,
    `GRANT SELECT, INSERT, DELETE ON operational_alerts TO ${role}`,
    `GRANT SELECT, INSERT, UPDATE ON integration_tokens, webhook_endpoints, webhook_deliveries, webhook_attempts TO ${role}`,
    `GRANT SELECT, INSERT, DELETE ON webhook_subscriptions TO ${role}`,
    `GRANT SELECT, INSERT, UPDATE ON absence_records TO ${role}`,
    `GRANT SELECT, INSERT ON future_setting_revisions, agreement_conditions, flex_period_conditions, work_protections TO ${role}`,
    `GRANT SELECT, INSERT, UPDATE ON workplaces, departments, employee_personnel, employment_histories, attendance_assignment_histories, work_rule_histories, holiday_calendar_histories, work_systems, shift_assignments, requests, leave_usages, closing_periods, agreements36, agreement36_findings TO ${role}`,
    `GRANT SELECT, INSERT ON employment_terms, attendance_assignments, work_system_versions, work_rules, holiday_calendars, request_corrections, request_decisions, punch_events, leave_grants, closing_events, closing_results TO ${role}`,
    `GRANT UPDATE (ip, user_agent, lat, lng) ON punch_events TO ${role}`,
    `GRANT SELECT, INSERT, DELETE ON calendar_overrides TO ${role}`,
    `GRANT UPDATE (seq, prev_hash, hash) ON audit_events TO ${role}`,
    `GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ${role}`,
  ];
  for (const s of statements) await pool.query(s);
}

/** アプリのロールが RLS を迂回できる状態でないかを確かめる(起動時の検査に使う) */
export async function checkConnectionRole(
  pool: pg.Pool,
): Promise<{ role: string; superuser: boolean; bypassRls: boolean }> {
  const { rows } = await pool.query<{ role: string; superuser: boolean; bypassrls: boolean }>(
    "SELECT current_user AS role, rolsuper AS superuser, rolbypassrls AS bypassrls FROM pg_roles WHERE rolname = current_user",
  );
  const r = rows[0];
  if (!r) throw new Error("cannot inspect the current role");
  return { role: r.role, superuser: r.superuser, bypassRls: r.bypassrls };
}
