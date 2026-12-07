import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { drizzlePostgres, pgExecutor } from "@kumibase/db-postgres";
import * as pgSchema from "@kumibase/db-postgres/schema";
import { findPgBin, startPgTestCluster } from "@kumibase/db-postgres/test-setup";
import type { SqlExecutor } from "@kumibase/db-sql";
import { d1Executor } from "@kumibase/db-sqlite/d1";
import { readMigrationStatements } from "@kumibase/db-sqlite/node";
import { openSqlite } from "@kumibase/db-sqlite/node";
import * as sqliteSchema from "@kumibase/db-sqlite/schema";
import type { MailMessage } from "@kumibase/platform-application";
import { drizzle } from "drizzle-orm/d1";
import { Miniflare } from "miniflare";

import { requestLanguage } from "../../i18n/locale.ts";
import { compose, type ComposeInput } from "../compose.ts";
import { assertProblemResponse } from "./problem-response.ts";

/**
 * HTTP の API の結合テスト。同じシナリオを SQLite と PostgreSQL で走らせ、HTTP から見たふるまいが DB で変わらないことを確かめる。
 */
export const BASE = "https://kumibase.test";
export const SETUP_TOKEN = "setup-token-0123456789";
export const PASSWORD = "correct horse battery staple";

export type Harness = {
  readSql: SqlExecutor["read"];
  app: Awaited<ReturnType<typeof compose>>;
  mails: MailMessage[];
  settle(): Promise<void>;
  setTime(seconds: number): void;
  close(): Promise<void>;
};

async function build(
  executorAndAuth: Pick<ComposeInput, "executor" | "auth" | "tenancy">,
  close: () => Promise<void>,
  integrations: Pick<ComposeInput, "webhookHosts" | "webhookSender" | "webhookDispatchOnChange"> = {},
): Promise<Harness> {
  const mails: MailMessage[] = [];
  const tasks: Promise<PromiseSettledResult<unknown>>[] = [];
  const settle = async () => {
    const failures: unknown[] = [];
    while (tasks.length) {
      const results = await Promise.all(tasks.splice(0));
      for (const result of results) if (result.status === "rejected") failures.push(result.reason);
    }
    if (failures.length) throw new AggregateError(failures, "test_background_tasks_failed");
  };
  let current = Date.UTC(2026, 3, 1, 0, 0, 0) / 1000;
  const app = await compose({
    ...executorAndAuth,
    ...integrations,
    baseUrl: BASE,
    clock: { now: () => current },
    personnelKey: "A".repeat(43),
    secret: "test-secret-test-secret-test-secret-0123",
    setupToken: SETUP_TOKEN,
    mail: { send: async (m) => void mails.push(m) },
    ipAddressHeaders: ["x-forwarded-for"],
    background: (task) => {
      tasks.push(
        Promise.resolve()
          .then(task)
          .then(
            (value): PromiseFulfilledResult<unknown> => ({ status: "fulfilled", value }),
            (reason: unknown): PromiseRejectedResult => ({ status: "rejected", reason }),
          ),
      );
    },
    version: "test",
  });
  return {
    readSql: executorAndAuth.executor.read.bind(executorAndAuth.executor),
    app,
    mails,
    setTime(seconds) {
      current = seconds;
    },
    settle,
    async close() {
      try {
        await settle();
      } finally {
        await close();
      }
    },
  };
}

export const harnesses: [
  string,
  (options?: Pick<ComposeInput, "webhookHosts" | "webhookSender" | "webhookDispatchOnChange">) => Promise<Harness>,
][] = [
  [
    "SQLite",
    async (options = {}) => {
      const dir = mkdtempSync(join(tmpdir(), "kumibase-app-"));
      const db = openSqlite(join(dir, "kumibase.db"));
      db.migrate();
      return build(
        {
          executor: db.executor,
          auth: { db: db.db, provider: "sqlite", schema: sqliteSchema, transaction: false },
          tenancy: "single",
        },
        async () => {
          db.close();
          rmSync(dir, { recursive: true, force: true });
        },
        options,
      );
    },
  ],
];
const pgBin = findPgBin();
if (pgBin) {
  harnesses.push([
    "PostgreSQL",
    async (options = {}) => {
      const cluster = await startPgTestCluster(pgBin);
      const pool = cluster.appPool();
      return build(
        {
          executor: pgExecutor(pool),
          auth: { db: drizzlePostgres(pool), provider: "pg", schema: pgSchema, transaction: true },
          tenancy: "multi",
        },
        () => cluster.stop(),
        options,
      );
    },
  ]);
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

/** Cookie と選んだテナントを保持する簡単なクライアント */
export function client(h: Harness, ip: string) {
  let cookie = "";
  let tenant: string | undefined;
  return {
    setTenant(id: string) {
      tenant = id;
    },
    async call(method: string, path: string, json?: unknown, extra: Record<string, string> = {}) {
      const headers: Record<string, string> = {
        "x-forwarded-for": ip,
        ...(cookie ? { cookie } : {}),
        ...(tenant ? { "x-kumibase-tenant": tenant } : {}),
        ...extra,
      };
      if (method !== "GET") headers.origin ??= BASE;
      if (json !== undefined) headers["content-type"] = "application/json";
      const res = await h.app.http.request(`${BASE}${path}`, {
        method,
        headers,
        ...(json === undefined ? {} : { body: JSON.stringify(json) }),
      });
      const set = res.headers.getSetCookie();
      if (set.length) {
        const jar = new Map(
          cookie
            .split("; ")
            .filter(Boolean)
            .map((c) => [c.slice(0, c.indexOf("=")), c] as const),
        );
        for (const s of set) {
          const pair = s.split(";")[0]!;
          jar.set(pair.slice(0, pair.indexOf("=")), pair);
        }
        cookie = [...jar.values()].join("; ");
      }
      const text = await res.text();
      assertProblemResponse(res, text, BASE, requestLanguage(new Headers(headers).get("accept-language")));
      const parsed: unknown = text ? JSON.parse(text) : null;
      if (parsed !== null && !isJsonObject(parsed)) throw new Error("unexpected_api_response");
      return { status: res.status, json: parsed };
    },
  };
}

export const integrationHarnesses: typeof harnesses = [
  ...harnesses,
  [
    "D1",
    async (options = {}) => {
      const mf = new Miniflare({
        modules: true,
        script: "export default { fetch() { return new Response('ok'); } };",
        compatibilityDate: "2026-08-01",
        d1Databases: { DB: crypto.randomUUID() },
      });
      const db = await mf.getD1Database("DB");
      for (const sql of readMigrationStatements()) await db.prepare(sql).run();
      return build(
        {
          executor: d1Executor(db),
          auth: { db: drizzle(db), provider: "sqlite", schema: sqliteSchema, transaction: false },
          tenancy: "single",
        },
        () => mf.dispose(),
        options,
      );
    },
  ],
];
