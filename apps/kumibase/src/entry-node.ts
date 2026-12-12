import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { serveStatic } from "@hono/node-server/serve-static";
import { checkConnectionRole, drizzlePostgres, grantAppRole, migratePostgres, pgExecutor } from "@kumibase/db-postgres";
import * as pgSchema from "@kumibase/db-postgres/schema";
import { openSqlite } from "@kumibase/db-sqlite/node";
import * as sqliteSchema from "@kumibase/db-sqlite/schema";
import { randomBase64Url } from "@kumibase/platform-domain";
import { Hono } from "hono";
import pg from "pg";

import { requestLanguage } from "./i18n/locale.ts";
import { compose, type ComposeInput } from "./server/compose.ts";
import { createConsoleRuntimeLogSink } from "./server/console-runtime-log.ts";
import { configuredMail } from "./server/mail.ts";
import { createFileAuditArchive } from "./server/node-audit-archive.ts";
import { createNodeLogSink } from "./server/node-log-sink.ts";
import { nodeLogOptions } from "./server/node-log-store.ts";
import { createNodeRuntimeLog, safeNodeError } from "./server/node-runtime-log.ts";
import { localSetupToken } from "./server/node-setup-token.ts";
import { makeProblem, problemHeadersFor } from "./server/problem.ts";
import { createNodeWebhookSender } from "./server/webhook-node.ts";
import { webhookHosts } from "./server/webhook-sender.ts";

/**
 * Node の入口(単一コンテナ・Docker Compose。ADR-0007)。
 *
 * 環境変数:
 * - DATABASE_URL                 file:/data/kumibase.db(既定)か postgres://...
 * - KUMIBASE_MIGRATION_DATABASE_URL  PostgreSQL でマイグレーションに使う接続(テーブルの所有者)。省略時は DATABASE_URL
 * - KUMIBASE_BASE_URL            公開 URL(既定 http://localhost:8080)
 * - BETTER_AUTH_SECRET           セッションの署名の鍵(本番では必須)
 * - KUMIBASE_PERSONNEL_KEY        個人情報の暗号鍵(32バイトの base64url)。未設定なら個人情報 API は無効
 * - KUMIBASE_SETUP_TOKEN         初期登録のトークン。省略時は非公開ファイルへ生成する
 * - KUMIBASE_SETUP_TOKEN_FILE    自動生成トークンの保存先。既定 .kumibase/setup-token
 * - KUMIBASE_LOG_DIR             JSONL運用ログの専用保存先。stdout/未設定なら標準出力のみ
 * - KUMIBASE_AUDIT_ARCHIVE_DIR   監査アーカイブの専用保存先。off/未設定なら無効
 * - KUMIBASE_TENANCY             single(既定)/ multi(PostgreSQL のみ。ADR-0011)
 * - KUMIBASE_IP_HEADER           信頼プロキシのIPヘッダ。TRUST_PROXY=1と組み合わせる。既定はsocket IP
 * - PORT                         既定 8080
 */
const VERSION = process.env.KUMIBASE_VERSION ?? "0.0.1";
const here = dirname(new URL(import.meta.url).pathname);
const env = (key: string) => process.env[key] || undefined;
let runtime: Awaited<ReturnType<typeof createNodeRuntimeLog>> | undefined;

async function main() {
  const logs = createNodeRuntimeLog(await createNodeLogSink(nodeLogOptions(process.env)));
  runtime = logs;
  let fatal = false;
  const terminate = (error: unknown) => {
    if (fatal) {
      process.exit(1);
    }
    fatal = true;
    logs.lifecycle("process_failed", "error", error);
    setTimeout(() => process.exit(1), 2_000).unref();
    void logs.close().then(
      () => process.exit(1),
      () => process.exit(1),
    );
  };
  process.on("uncaughtException", terminate);
  process.on("unhandledRejection", terminate);
  const databaseUrl = env("DATABASE_URL") ?? "file:/data/kumibase.db";
  const baseUrl = env("KUMIBASE_BASE_URL") ?? "http://localhost:8080";
  const tenancy = env("KUMIBASE_TENANCY") === "multi" ? "multi" : "single";
  const production = process.env.NODE_ENV === "production";
  let secret = env("BETTER_AUTH_SECRET");
  if (!secret) {
    if (production) throw new Error("BETTER_AUTH_SECRET is required in production");
    secret = randomBase64Url();
    logs.lifecycle("temporary_secret", "warn");
  }
  const background = (task: () => Promise<unknown>) => logs.background(task);
  const archiveDirectory = env("KUMIBASE_AUDIT_ARCHIVE_DIR");
  const auditArchive =
    archiveDirectory && archiveDirectory !== "off" ? await createFileAuditArchive(archiveDirectory) : undefined;
  const connections: (() => void | Promise<void>)[] = [];

  const forwardedHeader = env("KUMIBASE_IP_HEADER");
  if (forwardedHeader && env("KUMIBASE_TRUST_PROXY") !== "1")
    throw new Error("KUMIBASE_IP_HEADER requires KUMIBASE_TRUST_PROXY=1 and a header-overwriting trusted proxy");
  const ipHeaders = [forwardedHeader ?? "x-kumibase-remote-address"];
  let parts: Pick<ComposeInput, "executor" | "auth">;
  if (databaseUrl.startsWith("postgres://") || databaseUrl.startsWith("postgresql://")) {
    const migrationPool = new pg.Pool({
      connectionString: env("KUMIBASE_MIGRATION_DATABASE_URL") ?? databaseUrl,
      max: 1,
    });
    await migratePostgres(migrationPool, migrationsDir("pg"));
    // マイグレーション用の接続(テーブルの所有者)とアプリの接続が別なら、アプリのロールに必要な権限だけを与える(ADR-0004)
    const migrationUrl = env("KUMIBASE_MIGRATION_DATABASE_URL");
    if (migrationUrl && migrationUrl !== databaseUrl)
      await grantAppRole(migrationPool, decodeURIComponent(new URL(databaseUrl).username));
    await migrationPool.end();
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
    connections.push(() => pool.end());
    const role = await checkConnectionRole(pool);
    // RLS は追加の防御層。スーパーユーザー・BYPASSRLS では効かないので警告する(ADR-0004)
    if (role.superuser || role.bypassRls) logs.lifecycle("database_role_bypasses_rls", "warn");
    parts = {
      executor: pgExecutor(pool),
      auth: { db: drizzlePostgres(pool), provider: "pg", schema: pgSchema, transaction: true },
    };
  } else {
    if (tenancy === "multi") throw new Error("KUMIBASE_TENANCY=multi requires PostgreSQL");
    const file = databaseUrl.replace(/^file:/, "");
    mkdirSync(dirname(file), { recursive: true });
    const sqlite = openSqlite(file);
    sqlite.migrate(migrationsDir("sqlite"));
    connections.push(() => sqlite.close());
    parts = {
      executor: sqlite.executor,
      auth: { db: sqlite.db, provider: "sqlite", schema: sqliteSchema, transaction: false },
    };
  }

  const hosts = webhookHosts(env("KUMIBASE_WEBHOOK_HOSTS"));
  const webhookConfig = { webhookHosts: hosts, webhookSender: createNodeWebhookSender(hosts) };
  const mail = configuredMail({
    ...(env("KUMIBASE_MAIL_URL") ? { endpoint: env("KUMIBASE_MAIL_URL")! } : {}),
    ...(env("KUMIBASE_MAIL_TOKEN") ? { token: env("KUMIBASE_MAIL_TOKEN")! } : {}),
    ...(env("KUMIBASE_MAIL_FROM") ? { from: env("KUMIBASE_MAIL_FROM")! } : {}),
  });
  let setupToken = env("KUMIBASE_SETUP_TOKEN");
  const app = await compose({
    ...parts,
    ...webhookConfig,
    baseUrl,
    secret,
    personnelKey: env("KUMIBASE_PERSONNEL_KEY"),
    setupToken: undefined,
    tenancy,
    mail,
    ipAddressHeaders: ipHeaders,
    background,
    diagnostic: logs.diagnostic,
    requestId: logs.requestId,
    ...(auditArchive ? { auditArchive } : {}),
    ...(env("KUMIBASE_AUDIT_ALERT_EMAIL") ? { auditAlertEmail: env("KUMIBASE_AUDIT_ALERT_EMAIL")! } : {}),
    version: VERSION,
  });
  let server = app;
  if (await app.platform.setup.isRequired()) {
    // 初期登録が済んでいなければ、トークンを用意して組み立て直す
    if (!setupToken) {
      setupToken = await localSetupToken(env("KUMIBASE_SETUP_TOKEN_FILE") ?? resolve(".kumibase/setup-token"));
    }
    logs.lifecycle("setup_required", "warn");
    server = await compose({
      ...parts,
      ...webhookConfig,
      baseUrl,
      secret,
      personnelKey: env("KUMIBASE_PERSONNEL_KEY"),
      setupToken,
      tenancy,
      mail,
      ipAddressHeaders: ipHeaders,
      background,
      diagnostic: logs.diagnostic,
      requestId: logs.requestId,
      ...(auditArchive ? { auditArchive } : {}),
      ...(env("KUMIBASE_AUDIT_ALERT_EMAIL") ? { auditAlertEmail: env("KUMIBASE_AUDIT_ALERT_EMAIL")! } : {}),
      version: VERSION,
    });
  }

  const root = new Hono();
  root.onError((error, c) => {
    const language = requestLanguage(c.req.header("accept-language") ?? null);
    const body = makeProblem(baseUrl, 500, "internal_error", language);
    logs.diagnostic({ event: "http_exception", level: "error", error, correlationId: body.instance });
    return c.json(body, 500, problemHeadersFor(language));
  });
  root.use("*", async (c, next) => {
    const remote = getConnInfo(c).remote.address;
    c.req.raw.headers.delete("x-kumibase-remote-address");
    if (remote) c.req.raw.headers.set("x-kumibase-remote-address", remote);
    await next();
  });
  root.route("/", server.http);
  // 画面(SPA)。知らないパスは index.html を返し、画面の側で振り分ける
  const clientDir = join(here, "..", "client");
  root.use("/*", serveStatic({ root: clientDir }));
  root.get("/*", serveStatic({ root: clientDir, path: "index.html" }));

  // 監査ログの封印(ADR-0006)。書き込みのたびにも封印するが、取りこぼしを定期的に拾う
  let monitoring = false;
  const interval = setInterval(() => {
    if (monitoring) return;
    monitoring = true;
    void logs
      .scheduled(async () => {
        try {
          await server.monitor();
        } finally {
          await logs.cleanup();
        }
      })
      .then(
        () => {
          monitoring = false;
        },
        () => {
          monitoring = false;
        },
      );
  }, 60_000).unref();

  const port = Number(env("PORT") ?? 8080);
  const listener = serve(
    { fetch: (request, bindings) => logs.fetch(request, (incoming) => root.fetch(incoming, bindings)), port },
    (info) => logs.started(info.port),
  );
  listener.once("error", terminate);
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    clearInterval(interval);
    logs.lifecycle("shutdown_started");
    const timeout = setTimeout(() => {
      logs.lifecycle("shutdown_timeout", "error");
      process.exit(1);
    }, 10_000).unref();
    listener.close(() => {
      void (async () => {
        await logs.flush();
        for (const close of connections) await close();
        logs.lifecycle("shutdown_finished");
        await logs.close();
        clearTimeout(timeout);
      })().catch(async (error: unknown) => {
        logs.lifecycle("shutdown_finished", "error", error);
        await logs.close();
        process.exitCode = 1;
      });
    });
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

/** バンドルした配布物ではマイグレーションを dist/migrations に同梱する。開発時はパッケージのフォルダを使う */
function migrationsDir(dialect: "sqlite" | "pg"): string | undefined {
  const bundled = join(here, "..", "migrations", dialect);
  return existsSync(bundled) ? bundled : undefined;
}

main().catch(async (error: unknown) => {
  if (runtime) {
    runtime.lifecycle("startup_failed", "error", error);
    await runtime.close();
  } else {
    const id = crypto.randomUUID();
    await createConsoleRuntimeLogSink()
      .write(
        {
          schemaVersion: 1,
          event: "startup_failed",
          executionId: id,
          correlationId: id,
          startedAt: new Date().toISOString(),
          ...safeNodeError(error),
        },
        "error",
      )
      .catch(() => undefined);
  }
  process.exit(1);
});
