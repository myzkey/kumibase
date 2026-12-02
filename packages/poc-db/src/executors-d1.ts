import { SQLiteAsyncDialect } from "drizzle-orm/sqlite-core";

import { ConflictError, type Executor, type Statement } from "./core.ts";
import { assertInstanceTenant, toSql } from "./sql.ts";

/** Workers(D1)用の実行部。Node 専用のドライバを import しない(Workers のバンドルに入れないため) */
/**
 * D1(Workers のバインディングを直接使う)。対話的なトランザクションが無いため batch で確定する。
 * 前提条件(変更行数)は、直後にガードの INSERT を置き、CHECK 制約の違反で batch 全体を失敗させて表す。
 */
export function d1Executor(d1: D1DatabaseLike, instanceTenantId: string): Executor {
  return {
    dialect: "d1",
    read: async <T>(tenantId: string, stmt: Statement) => {
      assertInstanceTenant(instanceTenantId, tenantId);
      return (
        await d1
          .prepare(stmt.sql)
          .bind(...stmt.params)
          .all()
      ).results as T[];
    },
    commit: async (tenantId, statements) => {
      assertInstanceTenant(instanceTenantId, tenantId);
      await runD1Batch(d1, statements);
    },
  };
}

const GUARD_SQL = "INSERT INTO tx_guard (ok) SELECT CASE WHEN changes() = ? THEN 1 ELSE 0 END";

export async function runD1Batch(d1: D1DatabaseLike, statements: Statement[]): Promise<void> {
  const prepared: D1PreparedLike[] = [];
  let guarded = false;
  for (const s of statements) {
    prepared.push(d1.prepare(s.sql).bind(...s.params));
    if (s.expectChanges !== undefined) {
      prepared.push(d1.prepare(GUARD_SQL).bind(s.expectChanges));
      guarded = true;
    }
  }
  if (guarded) prepared.push(d1.prepare("DELETE FROM tx_guard"));
  try {
    await d1.batch(prepared);
  } catch (e) {
    if (/CHECK constraint failed/.test(String((e as Error).message)))
      throw new ConflictError(String((e as Error).message));
    throw e;
  }
}

/**
 * Drizzle で SQL を組み立て、D1 のバインディングの batch で実行する実行部。
 * Drizzle 0.45 の D1 の batch は生の SQL(db.run(sql))を受け付けないため、実行はバインディングに任せる。
 */
export function d1DrizzleExecutor(d1: D1DatabaseLike, instanceTenantId: string): Executor {
  const dialect = new SQLiteAsyncDialect();
  const build = (s: Statement): Statement => {
    const q = dialect.sqlToQuery(toSql(s));
    return {
      sql: q.sql,
      params: q.params,
      ...(s.expectChanges !== undefined ? { expectChanges: s.expectChanges } : {}),
    };
  };
  return {
    dialect: "d1",
    read: async <T>(tenantId: string, stmt: Statement) => {
      assertInstanceTenant(instanceTenantId, tenantId);
      const q = build(stmt);
      return (
        await d1
          .prepare(q.sql)
          .bind(...q.params)
          .all()
      ).results as T[];
    },
    commit: async (tenantId, statements) => {
      assertInstanceTenant(instanceTenantId, tenantId);
      await runD1Batch(d1, statements.map(build));
    },
  };
}

/** D1 バインディングのうち PoC で使う部分(@cloudflare/workers-types を入れずに済ませる) */
export interface D1PreparedLike {
  bind(...values: unknown[]): D1PreparedLike;
  all(): Promise<{ results: unknown[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface D1DatabaseLike {
  prepare(sql: string): D1PreparedLike;
  batch(statements: D1PreparedLike[]): Promise<unknown[]>;
  exec(sql: string): Promise<unknown>;
}
