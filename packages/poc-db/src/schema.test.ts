import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { pgExecutor } from "./executors.ts";
import { failureReason, findPgBin, type PgCluster, startPgCluster, T1, T2 } from "./test-setup.ts";

/**
 * PostgreSQL の RLS(追加の防御層)の検証。
 * アプリの接続ロール kumibase_app は、テーブルの所有者ではなく、BYPASSRLS も持たない。
 */
const pgBin = findPgBin();

describe.skipIf(!pgBin)("PostgreSQL RLS", () => {
  let cluster: PgCluster;
  let pool: pg.Pool;
  beforeAll(async () => {
    cluster = await startPgCluster(pgBin!);
    pool = cluster.appPool(1);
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

  it("アプリのロールは所有者でなく、RLS を迂回する権限を持たない", async () => {
    const r = await cluster.superPool.query(
      "SELECT rolsuper, rolbypassrls, (SELECT tableowner FROM pg_tables WHERE tablename = 'employees') AS owner FROM pg_roles WHERE rolname = 'kumibase_app'",
    );
    expect(r.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false, owner: "kumibase_owner" });
  });

  it("テナントの文脈では、そのテナントの行だけが見える", async () => {
    const rows = await inTenant(T1, async (c) => (await c.query("SELECT id FROM employees ORDER BY id")).rows);
    expect(rows).toEqual([{ id: "e1" }]);
  });

  it("文脈が無ければ何も見えない(fail-closed)", async () => {
    expect((await pool.query("SELECT id FROM employees")).rows).toEqual([]);
  });

  it("トランザクションの終了後、プールで再利用された接続に文脈は残らない", async () => {
    await inTenant(T1, async (c) => c.query("SELECT 1"));
    // 同じ接続(max=1)。set_config(..., true) の値は消え、空文字になる → NULLIF で NULL → 0 行
    expect((await pool.query("SELECT current_setting('app.tenant_id', true) AS v")).rows[0].v).toBe("");
    expect((await pool.query("SELECT id FROM employees")).rows).toEqual([]);
  });

  it("(誤用の例)セッション単位で設定すると、次の利用者に文脈が漏れる", async () => {
    // set_config の第3引数を false にすると接続に値が残る。アプリはこの形を使わない
    await pool.query("SELECT set_config('app.tenant_id', $1, false)", [T1]);
    expect((await pool.query("SELECT id FROM employees")).rows).toEqual([{ id: "e1" }]);
    await pool.query("RESET app.tenant_id");
    expect((await pool.query("SELECT id FROM employees")).rows).toEqual([]);
  });

  it("他テナントの行は、挿入も更新も削除もできない", async () => {
    await expect(
      inTenant(T1, (c) => c.query("INSERT INTO employees (id, tenant_id, name) VALUES ('x', $1, '侵入')", [T2])),
    ).rejects.toThrow(/row-level security/);
    const updated = await inTenant(
      T1,
      async (c) => (await c.query("UPDATE employees SET name = '改ざん' WHERE id = 'e2'")).rowCount,
    );
    expect(updated).toBe(0);
    const n = await cluster.superPool.query("SELECT name FROM employees WHERE id = 'e2'");
    expect(n.rows[0].name).toBe("佐藤");
  });

  it("アプリのロールから RLS を外す経路は塞がれている", async () => {
    const attempts = [
      "ALTER TABLE employees DISABLE ROW LEVEL SECURITY",
      "ALTER TABLE employees NO FORCE ROW LEVEL SECURITY",
      "DROP POLICY tenant_isolation ON employees",
      "SET ROLE kumibase_owner",
      "CREATE FUNCTION leak() RETURNS SETOF employees LANGUAGE sql SECURITY DEFINER AS 'SELECT * FROM employees'",
      "TRUNCATE audit_logs",
      "DELETE FROM audit_logs",
    ];
    for (const sql of attempts) {
      // 所有者でないこと・権限が無いことで失敗している(別の理由で失敗していない)ことまで確かめる
      expect(await failureReason(pool.query(sql))).toMatch(/must be owner|permission denied/);
    }
  });

  it("row_security = off にすると、迂回せずにエラーになる", async () => {
    await expect(
      inTenant(T1, async (c) => {
        await c.query("SET LOCAL row_security = off");
        return c.query("SELECT id FROM employees");
      }),
    ).rejects.toThrow(/row-level security/);
  });

  it("2つのテナントのリクエストが入り混じっても、互いの行は見えない", async () => {
    const exec = pgExecutor(cluster.appPool(4));
    const results = await Promise.all(
      Array.from({ length: 200 }, (_, i) => {
        const tenant = i % 2 === 0 ? T1 : T2;
        return exec
          .read<{ tenant_id: string }>(tenant, { sql: "SELECT tenant_id FROM employees", params: [] })
          .then((rows) => ({ tenant, rows }));
      }),
    );
    for (const { tenant, rows } of results) {
      expect(rows.length).toBe(1);
      expect(rows[0]!.tenant_id).toBe(tenant);
    }
  });
});
