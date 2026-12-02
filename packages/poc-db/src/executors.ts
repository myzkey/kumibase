import type Database from "better-sqlite3";
import { sql } from "drizzle-orm";
import { drizzle as drizzleSqlite } from "drizzle-orm/better-sqlite3";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import type pg from "pg";

import { ConflictError, type Executor, type Statement } from "./core.ts";
import { assertInstanceTenant, toSql } from "./sql.ts";

export { toSql } from "./sql.ts";
export * from "./executors-d1.ts";

/**
 * PostgreSQL。リクエストごとにトランザクションを張り、その中でだけテナントの文脈を設定する
 * (set_config の第3引数 true = トランザクション内に限る)。プールで接続が再利用されても文脈は残らない。
 */
export function pgExecutor(pool: pg.Pool): Executor {
  const db = drizzlePg(pool);
  const withTenant = async <T>(
    tenantId: string,
    fn: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<T>,
  ) =>
    db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.tenant_id', ${tenantId}, true)`);
      return fn(tx);
    });
  return {
    dialect: "postgres",
    read: <T>(tenantId: string, stmt: Statement) =>
      withTenant(tenantId, async (tx) => (await tx.execute(toSql(stmt))).rows as T[]),
    commit: (tenantId, statements) =>
      withTenant(tenantId, async (tx) => {
        for (const s of statements) {
          const r = await tx.execute(toSql(s));
          if (s.expectChanges !== undefined && r.rowCount !== s.expectChanges) {
            throw new ConflictError(`expected ${s.expectChanges} row(s), got ${r.rowCount}: ${s.sql}`);
          }
        }
      }),
  };
}

/**
 * SQLite(better-sqlite3)。トランザクションは同期なので、文の組を集めてから BEGIN IMMEDIATE の中で一気に実行する。
 */
export function sqliteExecutor(client: Database.Database, instanceTenantId: string): Executor {
  const db = drizzleSqlite(client);
  return {
    dialect: "sqlite",
    read: async <T>(tenantId: string, stmt: Statement) => {
      assertInstanceTenant(instanceTenantId, tenantId);
      return db.all<T>(toSql(stmt));
    },
    commit: async (tenantId, statements) => {
      assertInstanceTenant(instanceTenantId, tenantId);
      db.transaction(
        (tx) => {
          for (const s of statements) {
            const r = tx.run(toSql(s));
            if (s.expectChanges !== undefined && r.changes !== s.expectChanges) {
              throw new ConflictError(`expected ${s.expectChanges} row(s), got ${r.changes}: ${s.sql}`);
            }
          }
        },
        { behavior: "immediate" },
      );
    },
  };
}
