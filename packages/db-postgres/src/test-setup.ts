import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import pg from "pg";

import { grantAppRole, migratePostgres } from "./index.ts";

/** PostgreSQL のバイナリ(initdb・pg_ctl)。見つからなければ PostgreSQL のテストを飛ばす */
export function findPgBin(): string | null {
  const candidates = [
    process.env.PG_BIN,
    "/opt/homebrew/opt/postgresql@18/bin",
    "/usr/lib/postgresql/18/bin",
    "/usr/lib/postgresql/17/bin",
  ];
  for (const c of candidates) if (c && existsSync(join(c, "initdb"))) return c;
  try {
    return execFileSync("sh", ["-c", "dirname $(command -v initdb)"]).toString().trim() || null;
  } catch {
    return null;
  }
}

export type PgTestCluster = {
  /** スーパーユーザー(テストの特権操作だけに使う) */
  superPool: pg.Pool;
  /** アプリのロール(所有者でない・BYPASSRLS なし) */
  appPool(max?: number): pg.Pool;
  stop(): Promise<void>;
};

/**
 * 使い捨ての PostgreSQL。本番と同じく、所有者のロールでマイグレーションを流し、アプリのロールには必要な権限だけを与える。
 */
export async function startPgTestCluster(bin: string): Promise<PgTestCluster> {
  const dir = mkdtempSync(join(tmpdir(), "kumibase-pg-"));
  const data = join(dir, "data");
  const port = 40000 + Math.floor(Math.random() * 20000);
  execFileSync(join(bin, "initdb"), ["-D", data, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--no-locale"], {
    stdio: "ignore",
  });
  execFileSync(
    join(bin, "pg_ctl"),
    ["-D", data, "-o", `-k ${dir} -c listen_addresses='' -p ${port}`, "-l", join(dir, "log"), "-w", "start"],
    { stdio: "ignore" },
  );
  const connect = (user: string, database: string, max = 5) => new pg.Pool({ host: dir, port, user, database, max });

  const boot = connect("postgres", "postgres", 1);
  await boot.query("CREATE ROLE kumibase_owner LOGIN NOSUPERUSER NOBYPASSRLS");
  await boot.query("CREATE ROLE kumibase_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE");
  await boot.query("CREATE DATABASE kumibase OWNER kumibase_owner");
  await boot.end();

  const superPool = connect("postgres", "kumibase", 2);
  await superPool.query("REVOKE ALL ON SCHEMA public FROM PUBLIC");
  await superPool.query("GRANT ALL ON SCHEMA public TO kumibase_owner");
  const owner = connect("kumibase_owner", "kumibase", 1);
  await migratePostgres(owner);
  await grantAppRole(owner, "kumibase_app");
  await owner.end();

  const pools: pg.Pool[] = [];
  return {
    superPool,
    appPool(max = 10) {
      const p = connect("kumibase_app", "kumibase", max);
      pools.push(p);
      return p;
    },
    async stop() {
      await Promise.all([superPool.end(), ...pools.map((p) => p.end())]);
      execFileSync(join(bin, "pg_ctl"), ["-D", data, "-m", "immediate", "stop"], { stdio: "ignore" });
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
