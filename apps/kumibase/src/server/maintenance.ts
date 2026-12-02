import { execFileSync } from "node:child_process";
import { constants, chmodSync, copyFileSync, existsSync, openSync, closeSync, rmSync } from "node:fs";
import { join } from "node:path";

import { pgExecutor } from "@kumibase/db-postgres";
import { DATABASE_SCHEMA_VERSION, createSqlUnitOfWorkFactory, type SqlExecutor } from "@kumibase/db-sql";
import { openSqlite } from "@kumibase/db-sqlite/node";
import { createPlatform } from "@kumibase/platform-application";
import Database from "better-sqlite3";
import pg from "pg";

import { exportPortable, importPortable } from "./portable-archive.ts";
import { tokenHashVerifier } from "./token-verifier.ts";

type Result = { command: string; ok: true; detail: string };
const noForeignKeyErrors = (raw: unknown) => Array.isArray(raw) && raw.length === 0;
const report = (command: string, detail: string): Result => ({ command, ok: true, detail });
const platformFor = (db: SqlExecutor) =>
  createPlatform({
    tokenHashes: tokenHashVerifier,
    uow: createSqlUnitOfWorkFactory(db),
    clock: { now: () => Math.floor(Date.now() / 1000) },
    ids: { next: () => crypto.randomUUID() },
    auth: {
      async createPasswordUser() {
        throw new Error("maintenance authentication is disabled");
      },
    },
    mail: {
      configured: false,
      async send() {
        throw new Error("maintenance mail is disabled");
      },
    },
    config: { baseUrl: "http://localhost", tenancy: "multi", setupTokenHash: null },
  });
async function verify(db: SqlExecutor, requireSealed = true) {
  const uow = createSqlUnitOfWorkFactory(db),
    platform = platformFor(db);
  for (const tenant of await uow.begin().tenants.listAll()) {
    const result = await platform.audit.verify(tenant.id.value);
    if (!result.ok || (requireSealed && result.unsealed > 0)) throw new Error("audit_verification_failed_or_unsealed");
  }
}
const pgEnvironment = (url: string) => {
  const u = new URL(url);
  return {
    ...process.env,
    PGHOST: u.searchParams.get("host") ?? u.hostname,
    PGPORT: u.searchParams.get("port") ?? (u.port || "5432"),
    PGUSER: u.searchParams.get("user") ?? decodeURIComponent(u.username),
    PGPASSWORD: u.searchParams.get("password") ?? decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.slice(1)),
    ...(u.searchParams.get("sslmode") ? { PGSSLMODE: u.searchParams.get("sslmode")! } : {}),
  };
};

/** サーバーと別のローカル運用者CLI。既存DBへのrestoreは許可しない。 */
export async function maintenance(
  command: string,
  databaseUrl: string,
  file?: string,
  options: { pgBin?: string; personnelKey?: string } = {},
): Promise<Result> {
  if (command === "export" || command === "import") {
    if (!file) throw new Error("archive_file_required");
    if (command === "export") await exportPortable(databaseUrl, file);
    else await importPortable(databaseUrl, file, options);
    return report(
      command,
      command === "export"
        ? "portable archive created without authentication secrets"
        : "portable archive restored; reset credentials and enroll MFA before use",
    );
  }
  if (!["backup", "restore", "doctor", "audit-verify"].includes(command))
    throw new Error("unsupported_maintenance_command");
  const tool = (name: string) => (options.pgBin ? join(options.pgBin, name) : name);
  const isPg = /^postgres(ql)?:/.test(databaseUrl);
  if (isPg) {
    if (command === "backup") {
      if (!file) throw new Error("backup output is required");
      const fd = openSync(file, "wx", 0o600);
      closeSync(fd);
      try {
        execFileSync(tool("pg_dump"), ["--format=custom", "--file", file], {
          env: pgEnvironment(databaseUrl),
          stdio: ["ignore", "ignore", "pipe"],
        });
      } catch {
        rmSync(file, { force: true });
        throw new Error("postgres_backup_failed");
      }
      return report(command, "PostgreSQL custom backup created; keep encryption keys separately");
    }
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
    try {
      if (command === "restore") {
        if (!file) throw new Error("restore input is required");
        const { rows } = await pool.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema') AND table_type='BASE TABLE'",
        );
        if (rows[0]?.n !== 0) throw new Error("restore_target_must_be_empty");
        // pg_restore preserves trigger and RLS definitions; never disable them on an existing database.
        try {
          execFileSync(
            tool("pg_restore"),
            [
              "--single-transaction",
              "--exit-on-error",
              "--no-owner",
              "--dbname",
              decodeURIComponent(new URL(databaseUrl).pathname.slice(1)),
              file,
            ],
            { env: pgEnvironment(databaseUrl), stdio: ["ignore", "ignore", "pipe"] },
          );
        } catch {
          throw new Error("postgres_restore_failed");
        }
        return report(command, "restored into empty PostgreSQL; run doctor and audit-verify with configured roles");
      }
      if (command === "doctor") {
        await pool.query("SELECT 1");
        const schema = await pool.query<{ version: number }>("SELECT version FROM schema_version WHERE id=1");
        if (schema.rows[0]?.version !== DATABASE_SCHEMA_VERSION) throw new Error("database_schema_mismatch");
        const role = await pool.query<{ unsafe: boolean }>(
          "SELECT rolsuper OR rolbypassrls AS unsafe FROM pg_roles WHERE rolname=current_user",
        );
        return report(
          command,
          role.rows[0]?.unsafe
            ? "database reachable; administrative role bypasses RLS (use application role for server)"
            : "database reachable with non-bypass role",
        );
      }
      if (command === "audit-verify") {
        await verify(pgExecutor(pool));
        return report(command, "all sealed audit chains verified");
      }
      throw new Error("unknown maintenance command");
    } finally {
      await pool.end();
    }
  }
  const path = databaseUrl.replace(/^file:/, "");
  if (command === "restore") {
    if (!file) throw new Error("restore input is required");
    if (existsSync(path)) throw new Error("restore_target_must_not_exist");
    const source = new Database(file, { readonly: true, fileMustExist: true });
    try {
      const integrity = source.pragma("integrity_check", { simple: true });
      if (integrity !== "ok" || !noForeignKeyErrors(source.pragma("foreign_key_check")))
        throw new Error("backup_integrity_failed");
      await verify(
        {
          async read(_scope, sql, params) {
            return source.prepare<unknown[], Record<string, string | number | null>>(sql).all(...params);
          },
          async commit() {
            throw new Error("read only backup");
          },
        },
        false,
      );
    } finally {
      source.close();
    }
    copyFileSync(file, path, constants.COPYFILE_EXCL);
    chmodSync(path, 0o600);
    return report(command, "SQLite restored into new path with integrity and audit checks");
  }
  if (!existsSync(path)) throw new Error("database_does_not_exist");
  const db = openSqlite(path);
  try {
    if (command === "backup") {
      if (!file) throw new Error("backup output is required");
      const fd = openSync(file, "wx", 0o600);
      closeSync(fd);
      try {
        await db.client.backup(file);
        chmodSync(file, 0o600);
      } catch {
        rmSync(file, { force: true });
        throw new Error("sqlite_backup_failed");
      }
      return report(command, "consistent SQLite backup created; keep encryption keys separately");
    }
    if (command === "doctor") {
      const schema = db.client.prepare<[], { version: number }>("SELECT version FROM schema_version WHERE id=1").get();
      if (schema?.version !== DATABASE_SCHEMA_VERSION) throw new Error("database_schema_mismatch");
      if (
        db.client.pragma("integrity_check", { simple: true }) !== "ok" ||
        !noForeignKeyErrors(db.client.pragma("foreign_key_check"))
      )
        throw new Error("database_integrity_failed");
      return report(command, "SQLite integrity and foreign keys verified");
    }
    if (command === "audit-verify") {
      await verify(db.executor);
      return report(command, "all sealed audit chains verified");
    }
    throw new Error("unknown maintenance command");
  } finally {
    db.close();
  }
}
