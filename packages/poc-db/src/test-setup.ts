import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3";
import { Miniflare } from "miniflare";
import pg from "pg";

import { type Executor, GENESIS_HASH } from "./core.ts";
import { d1DrizzleExecutor, d1Executor, type D1DatabaseLike, pgExecutor, sqliteExecutor } from "./executors.ts";
import { PG_DDL, SQLITE_DDL } from "./schema.ts";

export const T1 = "tenant-1";
export const T2 = "tenant-2";

/** 各 DB の実行部と、テスト用の特権操作 */
export interface Harness {
  name: string;
  exec: Executor;
  /** 特権で監査ログの1行を書き換える(改ざんの再現) */
  tamper(seq: number): Promise<void>;
  /** 特権で封印済みの監査イベントを書き換える(方式B の改ざんの再現) */
  tamperEvent(seq: number): Promise<void>;
  /** 特権で行数を数える(RLS・テナントの判定を通さない) */
  countAll(table: string): Promise<number>;
  close(): Promise<void>;
}

const SEED = [
  { sql: "INSERT INTO tenants (id, name) VALUES (?, ?)", params: [T1, "会社1"] },
  { sql: "INSERT INTO tenants (id, name) VALUES (?, ?)", params: [T2, "会社2"] },
  { sql: "INSERT INTO audit_heads (tenant_id, seq, hash) VALUES (?, 0, ?)", params: [T1, GENESIS_HASH] },
  { sql: "INSERT INTO audit_heads (tenant_id, seq, hash) VALUES (?, 0, ?)", params: [T2, GENESIS_HASH] },
  { sql: "INSERT INTO employees (id, tenant_id, name) VALUES (?, ?, ?)", params: ["e1", T1, "山田"] },
  { sql: "INSERT INTO employees (id, tenant_id, name) VALUES (?, ?, ?)", params: ["e2", T2, "佐藤"] },
];

export function sqliteHarness(): Harness {
  const dir = mkdtempSync(join(tmpdir(), "kumibase-poc-sqlite-"));
  const client = new Database(join(dir, "db.sqlite"));
  client.pragma("journal_mode = WAL");
  client.pragma("busy_timeout = 5000");
  client.pragma("foreign_keys = ON");
  for (const s of SQLITE_DDL) client.exec(s);
  for (const s of SEED) client.prepare(s.sql).run(...s.params);
  return {
    name: "sqlite",
    exec: sqliteExecutor(client, T1),
    async tamper(seq) {
      client.exec("DROP TRIGGER audit_logs_no_update");
      client.prepare("UPDATE audit_logs SET payload = '{\"x\":1}' WHERE tenant_id = ? AND seq = ?").run(T1, seq);
    },
    async tamperEvent(seq) {
      client.exec("DROP TRIGGER audit_events_seal_only");
      client.prepare("UPDATE audit_events SET payload = '{\"x\":1}' WHERE tenant_id = ? AND seq = ?").run(T1, seq);
    },
    async countAll(table) {
      return (client.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
    },
    async close() {
      client.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export async function d1Harness(useDrizzle = false): Promise<Harness> {
  const mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('') } }",
    d1Databases: ["DB"],
  });
  const d1 = (await mf.getD1Database("DB")) as unknown as D1DatabaseLike;
  for (const s of SQLITE_DDL) await d1.prepare(s).run();
  await d1.batch(SEED.map((s) => d1.prepare(s.sql).bind(...s.params)));
  return {
    name: useDrizzle ? "d1 (drizzle)" : "d1",
    exec: useDrizzle ? d1DrizzleExecutor(d1, T1) : d1Executor(d1, T1),
    async tamper(seq) {
      await d1.prepare("DROP TRIGGER audit_logs_no_update").run();
      await d1
        .prepare("UPDATE audit_logs SET payload = '{\"x\":1}' WHERE tenant_id = ? AND seq = ?")
        .bind(T1, seq)
        .run();
    },
    async tamperEvent(seq) {
      await d1.prepare("DROP TRIGGER audit_events_seal_only").run();
      await d1
        .prepare("UPDATE audit_events SET payload = '{\"x\":1}' WHERE tenant_id = ? AND seq = ?")
        .bind(T1, seq)
        .run();
    },
    async countAll(table) {
      return ((await d1.prepare(`SELECT count(*) AS n FROM ${table}`).all()).results[0] as { n: number }).n;
    },
    async close() {
      await mf.dispose();
    },
  };
}

/** PostgreSQL のバイナリ(initdb・pg_ctl)。見つからなければ PG のテストを飛ばす */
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

export interface PgCluster {
  superPool: pg.Pool;
  appPool(max?: number): pg.Pool;
  stop(): void;
}

/** 使い捨ての PostgreSQL クラスタ(UNIX ソケットのみで待ち受ける) */
export async function startPgCluster(bin: string): Promise<PgCluster> {
  const dir = mkdtempSync(join(tmpdir(), "kumibase-poc-pg-"));
  const data = join(dir, "data");
  const port = 50000 + Math.floor(Math.random() * 10000);
  execFileSync(join(bin, "initdb"), ["-D", data, "-U", "postgres", "--auth=trust", "-E", "UTF8", "--no-locale"], {
    stdio: "ignore",
  });
  execFileSync(
    join(bin, "pg_ctl"),
    ["-D", data, "-o", `-k ${dir} -c listen_addresses='' -p ${port}`, "-l", join(dir, "log"), "-w", "start"],
    { stdio: "ignore" },
  );
  const conn = (user: string, database: string, max = 5) => new pg.Pool({ host: dir, port, user, database, max });

  const boot = conn("postgres", "postgres", 1);
  await boot.query("CREATE ROLE kumibase_owner NOLOGIN");
  await boot.query("CREATE ROLE kumibase_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE");
  await boot.query("CREATE DATABASE kumibase OWNER kumibase_owner");
  await boot.end();

  const superPool = conn("postgres", "kumibase", 2);
  await superPool.query("REVOKE ALL ON SCHEMA public FROM PUBLIC");
  await superPool.query("GRANT USAGE ON SCHEMA public TO kumibase_app");
  await superPool.query("GRANT ALL ON SCHEMA public TO kumibase_owner");
  const c = await superPool.connect();
  try {
    await c.query("SET ROLE kumibase_owner");
    for (const s of PG_DDL) await c.query(s);
  } finally {
    await c.query("RESET ROLE");
    c.release();
  }
  for (const s of SEED) {
    let i = 0;
    await superPool.query(
      s.sql.replace(/\?/g, () => `$${++i}`),
      s.params,
    );
  }
  const pools: pg.Pool[] = [];
  return {
    superPool,
    appPool(max = 10) {
      const p = conn("kumibase_app", "kumibase", max);
      pools.push(p);
      return p;
    },
    stop() {
      void Promise.all([superPool.end(), ...pools.map((p) => p.end())]).finally(() => {
        try {
          execFileSync(join(bin, "pg_ctl"), ["-D", data, "-m", "immediate", "stop"], { stdio: "ignore" });
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      });
    },
  };
}

export async function pgHarness(cluster: PgCluster): Promise<Harness> {
  const pool = cluster.appPool(10);
  return {
    name: "postgres",
    exec: pgExecutor(pool),
    async tamper(seq) {
      await cluster.superPool.query("ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_append_only");
      await cluster.superPool.query("UPDATE audit_logs SET payload = '{\"x\":1}' WHERE tenant_id = $1 AND seq = $2", [
        T1,
        seq,
      ]);
      await cluster.superPool.query("ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_append_only");
    },
    async tamperEvent(seq) {
      await cluster.superPool.query("ALTER TABLE audit_events DISABLE TRIGGER audit_events_seal_only");
      await cluster.superPool.query("UPDATE audit_events SET payload = '{\"x\":1}' WHERE tenant_id = $1 AND seq = $2", [
        T1,
        seq,
      ]);
      await cluster.superPool.query("ALTER TABLE audit_events ENABLE TRIGGER audit_events_seal_only");
    },
    async countAll(table) {
      return Number((await cluster.superPool.query(`SELECT count(*) AS n FROM ${table}`)).rows[0].n);
    },
    async close() {},
  };
}

/** 失敗の理由を、包まれた原因(cause)までたどって集める。Drizzle はドライバのエラーを "Failed query" で包むため */
export async function failureReason(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (e) {
    const parts: string[] = [];
    for (let cur: unknown = e, depth = 0; cur && depth < 5; cur = (cur as { cause?: unknown }).cause, depth++) {
      parts.push(cur instanceof Error ? cur.message : JSON.stringify(cur));
    }
    return parts.join(" <- ");
  }
  throw new Error("expected the operation to fail, but it succeeded");
}
