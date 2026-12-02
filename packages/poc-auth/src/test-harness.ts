import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type Executor } from "@kumibase/poc-db/core";
import { d1Executor, type D1DatabaseLike, pgExecutor, sqliteExecutor } from "@kumibase/poc-db/executors";
import Database from "better-sqlite3";
import { drizzle as drizzleSqlite } from "drizzle-orm/better-sqlite3";
import { drizzle as drizzleD1 } from "drizzle-orm/d1";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { Miniflare } from "miniflare";
import pg from "pg";

import { createApp } from "./app.ts";
import { createAuth } from "./auth.ts";
import type { MailSender } from "./ports.ts";
import * as pgSchema from "./schema-pg.ts";
import * as sqliteSchema from "./schema-sqlite.ts";
import { executorStore } from "./store.ts";

export const T1 = "tenant-1";
export const T2 = "tenant-2";
export const BASE_URL = "http://kumibase.test";

const migration = (dialect: "sqlite" | "pg") =>
  readFileSync(join(import.meta.dirname, "..", "migrations", dialect, "0000_init.sql"), "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);

const SEED = [
  ["INSERT INTO tenants (id, name) VALUES (?, ?)", [T1, "会社1"]],
  ["INSERT INTO tenants (id, name) VALUES (?, ?)", [T2, "会社2"]],
  ["INSERT INTO employees (id, tenant_id, name) VALUES (?, ?, ?)", ["e1", T1, "山田"]],
  ["INSERT INTO employees (id, tenant_id, name) VALUES (?, ?, ?)", ["e2", T2, "佐藤"]],
] as const;

export interface AuthHarness {
  name: string;
  multiTenant: boolean;
  app: ReturnType<typeof createApp>;
  auth: ReturnType<typeof createAuth>;
  store: ReturnType<typeof executorStore>;
  mails: { to: string; subject: string; text: string }[];
  close(): Promise<void>;
}

function build(
  name: string,
  multiTenant: boolean,
  db: unknown,
  provider: "pg" | "sqlite",
  exec: Executor,
  close: () => Promise<void>,
): AuthHarness {
  const mails: AuthHarness["mails"] = [];
  const mail: MailSender = { send: async (m) => void mails.push(m) };
  const store = executorStore(exec, () => T1);
  const auth = createAuth({
    db,
    provider,
    schema: provider === "pg" ? pgSchema : sqliteSchema,
    transaction: provider === "pg",
    store,
    mail,
    baseURL: BASE_URL,
    secret: "poc-secret-poc-secret-poc-secret-0123456789",
  });
  const app = createApp(auth, store, { baseURL: BASE_URL, ...(multiTenant ? {} : { singleTenantId: T1 }) });
  return { name, multiTenant, app, auth, store, mails, close };
}

export async function sqliteAuth(): Promise<AuthHarness> {
  const dir = mkdtempSync(join(tmpdir(), "kumibase-poc-auth-"));
  const client = new Database(join(dir, "db.sqlite"));
  client.pragma("journal_mode = WAL");
  client.pragma("foreign_keys = ON");
  for (const s of migration("sqlite")) client.exec(s);
  client.exec("CREATE TABLE tx_guard (ok INTEGER NOT NULL CHECK (ok = 1))");
  for (const [sql, params] of SEED) client.prepare(sql).run(...params);
  return build("sqlite", false, drizzleSqlite(client), "sqlite", sqliteExecutor(client, T1), async () => {
    client.close();
    rmSync(dir, { recursive: true, force: true });
  });
}

export async function d1Auth(): Promise<AuthHarness> {
  const mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('') } }",
    d1Databases: ["DB"],
  });
  const d1 = (await mf.getD1Database("DB")) as unknown as D1DatabaseLike;
  for (const s of migration("sqlite")) await d1.prepare(s).run();
  await d1.prepare("CREATE TABLE tx_guard (ok INTEGER NOT NULL CHECK (ok = 1))").run();
  await d1.batch(SEED.map(([sql, params]) => d1.prepare(sql).bind(...params)));
  return build("d1", false, drizzleD1(d1 as never), "sqlite", d1Executor(d1, T1), () => mf.dispose());
}

export async function pgAuth(bin: string): Promise<AuthHarness> {
  const dir = mkdtempSync(join(tmpdir(), "kumibase-poc-auth-pg-"));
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
  const pool = new pg.Pool({ host: dir, port, user: "postgres", database: "postgres", max: 5 });
  for (const s of migration("pg")) await pool.query(s);
  for (const [sql, params] of SEED) {
    let i = 0;
    await pool.query(
      sql.replace(/\?/g, () => `$${++i}`),
      [...params],
    );
  }
  return build("postgres", true, drizzlePg(pool), "pg", pgExecutor(pool), async () => {
    await pool.end();
    execFileSync(join(bin, "pg_ctl"), ["-D", data, "-m", "immediate", "stop"], { stdio: "ignore" });
    rmSync(dir, { recursive: true, force: true });
  });
}
