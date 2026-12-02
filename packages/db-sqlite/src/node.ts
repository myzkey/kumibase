import { chmodSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { DATABASE_SCHEMA_VERSION, conflict, isUniqueViolation, type Row, type SqlExecutor } from "@kumibase/db-sql";
import { ConflictError } from "@kumibase/platform-domain";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

import { latestMigrationTimestamp } from "./migrations.ts";

/** マイグレーションの置き場所(SQLite と D1 で共用。ADR-0009) */
export const MIGRATIONS_FOLDER = join(import.meta.dirname, "..", "migrations");

/**
 * Node の SQLite(better-sqlite3)。単一コンテナの配布で使う(1社1インスタンス)。
 * better-sqlite3 は同期の API なので、書き込みの組を集めてから BEGIN IMMEDIATE の中で一気に実行する(ADR-0005)。
 */
export function openSqlite(path: string) {
  const client = new Database(path);
  client.pragma("journal_mode = WAL");
  client.pragma("busy_timeout = 5000");
  client.pragma("foreign_keys = ON");
  const db = drizzle(client);

  const executor: SqlExecutor = {
    async read(_scope, sql, params) {
      return client.prepare<unknown[], Row>(sql).all(...params);
    },
    async commit(_scope, statements) {
      try {
        client
          .transaction(() => {
            for (const op of statements) {
              const r = client.prepare(op.sql).run(...op.params);
              if (op.expectChanges !== undefined && r.changes !== op.expectChanges) {
                throw conflict(`expected ${op.expectChanges} row(s), got ${r.changes}`);
              }
            }
          })
          .immediate();
      } catch (e) {
        if (e instanceof ConflictError) throw e;
        if (isUniqueViolation(e)) throw conflict("unique constraint violated", e);
        throw e;
      }
    },
  };

  return {
    client,
    /** Better Auth の Drizzle アダプタに渡す */
    db,
    executor,
    /** マイグレーションを適用する。バンドルした配布物では、同梱したフォルダを渡す */
    migrate(folder: string = MIGRATIONS_FOLDER) {
      const latest = latestMigrationTimestamp(folder);
      if (client.prepare("SELECT name FROM sqlite_master WHERE name='schema_version'").get()) {
        const metadata = client.prepare<[], { version: number }>("SELECT version FROM schema_version WHERE id=1").get();
        if ((metadata?.version ?? 0) > DATABASE_SCHEMA_VERSION)
          throw new Error("database_schema_newer_than_application");
      }
      const hasHistory = client
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
        .get();
      const current = hasHistory
        ? (client.prepare<[], { n: number | null }>("SELECT max(created_at) AS n FROM __drizzle_migrations").get()?.n ??
          0)
        : 0;
      if (current > latest) throw new Error("database_schema_newer_than_application");
      if (
        path !== ":memory:" &&
        current < latest &&
        client.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tenants'").get()
      ) {
        const target = `${path}.pre-migrate-${Date.now()}-${crypto.randomUUID()}.sqlite`;
        client.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
        chmodSync(target, 0o600);
        console.warn(`[kumibase] pre-migration backup: ${target}`);
      }
      migrate(db, { migrationsFolder: folder });
    },
    close() {
      client.close();
    },
  };
}

/** マイグレーションの SQL を文ごとに読む(D1 のテストなど、drizzle の migrator を使えない場所で使う) */
export function readMigrationStatements(folder: string = MIGRATIONS_FOLDER): string[] {
  return readdirSync(folder)
    .filter((f) => f.endsWith(".sql"))
    .toSorted()
    .flatMap((f) => readFileSync(join(folder, f), "utf8").split("--> statement-breakpoint"))
    .map((s) => s.trim())
    .filter(Boolean);
}
