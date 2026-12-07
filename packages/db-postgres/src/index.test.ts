import { createSqlUnitOfWorkFactory } from "@kumibase/db-sql";
import { defineSchemaConstraintContract } from "@kumibase/db-sql/testing";
import { defineRepositoryContract } from "@kumibase/platform-application/testing";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { checkConnectionRole, pgExecutor, toPgPlaceholders } from "./index.ts";
import { findPgBin, type PgTestCluster, startPgTestCluster } from "./test-setup.ts";

const bin = findPgBin();

if (bin) {
  defineSchemaConstraintContract("PostgreSQL", async () => {
    const cluster = await startPgTestCluster(bin);
    return {
      // スーパーユーザーは RLS を迂回するが、CHECK 制約は効く
      async run(sql, params) {
        await cluster.superPool.query(toPgPlaceholders(sql), [...params]);
      },
      close: () => cluster.stop(),
    };
  });

  defineRepositoryContract("PostgreSQL", async () => {
    const cluster = await startPgTestCluster(bin);
    const executor = pgExecutor(cluster.appPool());
    return {
      uow: createSqlUnitOfWorkFactory(executor),
      multiTenant: true,
      async seedTenant(t) {
        await cluster.superPool.query(
          "INSERT INTO tenants (id, name, enterprise_size, created_at) VALUES ($1, $2, $3, $4)",
          [t.id.value, t.name.value, t.size.value, t.createdAt.value],
        );
      },
      async tamperAuditRecord(tenantId, seq) {
        await cluster.superPool.query("ALTER TABLE audit_events DISABLE TRIGGER audit_events_seal_only");
        await cluster.superPool.query(
          `UPDATE audit_events SET data = '{"tampered":true}' WHERE tenant_id = $1 AND seq = $2`,
          [tenantId, seq],
        );
        await cluster.superPool.query("ALTER TABLE audit_events ENABLE TRIGGER audit_events_seal_only");
      },
      close: () => cluster.stop(),
    };
  });
}

/** 失敗の理由を、包まれた原因までたどって集める */
async function failureReason(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (e) {
    const parts: string[] = [];
    for (let cur: unknown = e, depth = 0; cur instanceof Error && depth < 5; cur = cur.cause, depth++)
      parts.push(cur.message);
    return parts.join(" <- ");
  }
  throw new Error("expected the operation to fail, but it succeeded");
}

describe.skipIf(!bin)("PostgreSQL の RLS(ADR-0004)", () => {
  let cluster: PgTestCluster;
  let pool: pg.Pool;
  const A = crypto.randomUUID();
  const B = crypto.randomUUID();

  beforeAll(async () => {
    cluster = await startPgTestCluster(bin!);
    pool = cluster.appPool(1);
    for (const id of [A, B]) {
      await cluster.superPool.query(
        "INSERT INTO tenants (id, name, enterprise_size, created_at) VALUES ($1, $1, 'sme', 0)",
        [id],
      );
      await cluster.superPool.query(
        "INSERT INTO employees (id, tenant_id, employee_code, name, hire_date, version, created_at, updated_at) VALUES ($1, $2, '1', 'x', '2026-04-01', 1, 0, 0)",
        [crypto.randomUUID(), id],
      );
    }
  }, 60_000);
  afterAll(() => cluster?.stop());

  const inTenant = async <T>(tenantId: string, fn: (c: pg.PoolClient) => Promise<T>) => {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
      const r = await fn(c);
      await c.query("COMMIT");
      return r;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  };

  it("アプリのロールはスーパーユーザーでなく、RLS を迂回できない", async () => {
    expect(await checkConnectionRole(pool)).toEqual({ role: "kumibase_app", superuser: false, bypassRls: false });
  });

  it("tenant_id を持つ表は、識別の表を除いてすべて RLS が有効かつ強制されている", async () => {
    const identityTables = new Set(["tenants", "setup_lock", "memberships", "invitations"]);
    const { rows } = await cluster.superPool.query<{
      table: string;
      enabled: boolean;
      forced: boolean;
      policies: string;
    }>(`
      SELECT c.relname AS table, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
             (SELECT count(*) FROM pg_policies p WHERE p.tablename = c.relname)::text AS policies
      FROM pg_class c JOIN information_schema.columns col ON col.table_name = c.relname AND col.column_name = 'tenant_id'
      WHERE c.relkind = 'r' AND col.table_schema = 'public'`);
    const tenantTables = rows.filter((r) => !identityTables.has(r.table));
    expect(tenantTables.map((r) => r.table).toSorted()).toEqual(
      [
        "integration_tokens",
        "webhook_endpoints",
        "webhook_subscriptions",
        "webhook_deliveries",
        "webhook_attempts",
        "flex_period_conditions",
        "work_protections",
        "absence_records",
        "future_setting_revisions",
        "agreement_conditions",
        "data_revisions",
        "operational_alerts",
        "audit_events",
        "audit_heads",
        "idempotency_keys",
        "employees",
        "workplaces",
        "departments",
        "employee_personnel",
        "employment_histories",
        "employment_terms",
        "attendance_assignment_histories",
        "attendance_assignments",
        "work_systems",
        "work_system_versions",
        "work_rule_histories",
        "work_rules",
        "holiday_calendar_histories",
        "holiday_calendars",
        "calendar_overrides",
        "shift_assignments",
        "requests",
        "request_corrections",
        "request_decisions",
        "punch_events",
        "leave_grants",
        "leave_usages",
        "closing_periods",
        "closing_events",
        "closing_results",
        "agreements36",
        "agreement36_findings",
      ].toSorted(),
    );
    for (const r of tenantTables) expect(r, r.table).toMatchObject({ enabled: true, forced: true, policies: "1" });
  });

  it("文脈の中では自テナントの行だけ、文脈が無ければ何も見えない", async () => {
    expect((await inTenant(A, (c) => c.query("SELECT tenant_id FROM employees"))).rows).toEqual([{ tenant_id: A }]);
    expect((await pool.query("SELECT tenant_id FROM employees")).rows).toEqual([]);
  });

  it("トランザクションの終了後、プールで再利用された接続に文脈は残らない", async () => {
    await inTenant(A, (c) => c.query("SELECT 1"));
    expect((await pool.query("SELECT tenant_id FROM employees")).rows).toEqual([]);
  });

  it("他テナントの行は挿入できず、更新しても 0 行", async () => {
    const insert = inTenant(A, (c) =>
      c.query(
        "INSERT INTO employees (id, tenant_id, employee_code, name, hire_date, version, created_at, updated_at) VALUES ($1, $2, '2', 'x', '2026-04-01', 1, 0, 0)",
        [crypto.randomUUID(), B],
      ),
    );
    expect(await failureReason(insert)).toMatch(/row-level security/);
    expect(
      (await inTenant(A, (c) => c.query("UPDATE employees SET name = 'y' WHERE tenant_id = $1", [B]))).rowCount,
    ).toBe(0);
  });

  it("アプリのロールから RLS・監査ログの保護を外す経路は塞がれている", async () => {
    const attempts = [
      "ALTER TABLE employees DISABLE ROW LEVEL SECURITY",
      "DROP POLICY tenant_isolation ON employees",
      "SET ROLE kumibase_owner",
      "CREATE FUNCTION leak() RETURNS SETOF employees LANGUAGE sql SECURITY DEFINER AS 'SELECT * FROM employees'",
      "TRUNCATE audit_events",
      "DELETE FROM audit_events",
      "ALTER TABLE audit_events DISABLE TRIGGER audit_events_seal_only",
    ];
    for (const sql of attempts)
      expect(await failureReason(pool.query(sql)), sql).toMatch(/must be owner|permission denied/);
  });

  it("監査イベントは封印の列以外を更新できない(列単位の権限)", async () => {
    expect(await failureReason(inTenant(A, (c) => c.query("UPDATE audit_events SET action = 'x'")))).toMatch(
      /permission denied/,
    );
  });
});
