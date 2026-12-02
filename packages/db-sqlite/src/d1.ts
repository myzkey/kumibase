import {
  DATABASE_SCHEMA_VERSION,
  conflict,
  isUniqueViolation,
  type Row,
  type SqlExecutor,
  type SqlValue,
} from "@kumibase/db-sql";

/**
 * Cloudflare D1。Workers の配布で使う(1社1インスタンス)。Node 専用のドライバを import しない。
 *
 * D1 は対話的なトランザクションを持たず、batch の原子性だけを保証する。WHERE に一致しない UPDATE は失敗しない。
 * そこで前提条件(変更行数)のある文の直後にガードの INSERT を置き、CHECK 制約の違反で batch 全体を失敗させる(PoC-0001)。
 */
export type D1PreparedStatementLike = {
  bind(...values: SqlValue[]): D1PreparedStatementLike;
  all(): Promise<{ results: Row[] }>;
};

export interface D1DatabaseLike {
  prepare(sql: string): D1PreparedStatementLike;
  batch(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
}

const GUARD_SQL = "INSERT INTO tx_guard (ok) SELECT CASE WHEN changes() = ? THEN 1 ELSE 0 END";

export function d1Executor(d1: D1DatabaseLike): SqlExecutor {
  return {
    async read(_scope, sql, params) {
      return (
        await d1
          .prepare(sql)
          .bind(...params)
          .all()
      ).results;
    },
    async commit(_scope, statements) {
      const prepared: D1PreparedStatementLike[] = [];
      let guarded = false;
      for (const op of statements) {
        prepared.push(d1.prepare(op.sql).bind(...op.params));
        if (op.expectChanges !== undefined) {
          prepared.push(d1.prepare(GUARD_SQL).bind(op.expectChanges));
          guarded = true;
        }
      }
      if (guarded) prepared.push(d1.prepare("DELETE FROM tx_guard").bind());
      try {
        await d1.batch(prepared);
      } catch (e) {
        if (e instanceof Error && /CHECK constraint failed: tx_guard/.test(e.message))
          throw conflict("a precondition did not hold", e);
        if (isUniqueViolation(e)) throw conflict("unique constraint violated", e);
        throw e;
      }
    },
  };
}

/** D1はwranglerの履歴形式に依存せず、DB自身のschema世代を確認する。 */
export async function assertD1Schema(d1: D1DatabaseLike): Promise<void> {
  const { results } = await d1.prepare("SELECT version FROM schema_version WHERE id = 1").all();
  const version = results[0]?.version;
  if (typeof version !== "number" || version !== DATABASE_SCHEMA_VERSION)
    throw new Error(
      typeof version === "number" && version > DATABASE_SCHEMA_VERSION
        ? "database_schema_newer_than_application"
        : "database_migration_required",
    );
}
