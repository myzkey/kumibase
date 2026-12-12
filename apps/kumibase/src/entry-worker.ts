import { assertD1Schema, d1Executor } from "@kumibase/db-sqlite/d1";
import * as sqliteSchema from "@kumibase/db-sqlite/schema";
import { drizzle } from "drizzle-orm/d1";

import { requestLanguage } from "./i18n/locale.ts";
import { createR2AuditArchive } from "./server/audit-archive.ts";
import { compose } from "./server/compose.ts";
import { configuredMail } from "./server/mail.ts";
import { makeProblem, problemHeadersFor } from "./server/problem.ts";
import { createR2RuntimeLogSink } from "./server/r2-runtime-log-sink.ts";
import { beginRuntimeExecution, recordHttpExecution, recordScheduledExecution } from "./server/r2-runtime-log.ts";
import type { RuntimeDiagnosticReporter } from "./server/runtime-diagnostic.ts";
import { createSinkDiagnosticReporter } from "./server/sink-runtime-diagnostic.ts";
import { webhookHosts } from "./server/webhook-sender.ts";
import type { WorkerEnv as Env, WorkerContext as ExecutionContextLike } from "./worker-types.ts";

/**
 * Cloudflare Workers の入口(ADR-0015)。1社1インスタンスで、DB は D1。
 * 画面(SPA)は静的アセットとして Cloudflare が配り、/api/* と /.well-known/* だけがここに来る。
 *
 * 束縛と secret:
 * - DB                  D1
 * - BETTER_AUTH_SECRET  セッションの署名の鍵(secret。必須)
 * - KUMIBASE_SETUP_TOKEN 初期登録のトークン(secret。Deploy ボタンの画面で入力する。ADR-0008)
 * - KUMIBASE_BASE_URL   公開 URL(省略時はリクエストの URL から決める)
 */
/** リクエストごとの ctx を渡す。前のリクエストの waitUntil をキャッシュしない。 */
async function appFor(env: Env, baseUrl: string, ctx: ExecutionContextLike, diagnostic: RuntimeDiagnosticReporter) {
  if (!env.BETTER_AUTH_SECRET) throw new Error("BETTER_AUTH_SECRET is required");
  await assertD1Schema(env.DB);
  const drizzleDb = drizzle(env.DB);
  return compose({
    executor: d1Executor(env.DB),
    webhookHosts: webhookHosts(env.KUMIBASE_WEBHOOK_HOSTS),
    auth: { db: drizzleDb, provider: "sqlite", schema: sqliteSchema, transaction: false },
    baseUrl,
    secret: env.BETTER_AUTH_SECRET,
    personnelKey: env.KUMIBASE_PERSONNEL_KEY,
    setupToken: env.KUMIBASE_SETUP_TOKEN,
    tenancy: "single",
    mail: configuredMail({
      ...(env.KUMIBASE_MAIL_URL ? { endpoint: env.KUMIBASE_MAIL_URL } : {}),
      ...(env.KUMIBASE_MAIL_TOKEN ? { token: env.KUMIBASE_MAIL_TOKEN } : {}),
      ...(env.KUMIBASE_MAIL_FROM ? { from: env.KUMIBASE_MAIL_FROM } : {}),
    }),
    ipAddressHeaders: ["cf-connecting-ip"],
    background: (task) => ctx.waitUntil(task()),
    diagnostic,
    ...(env.KUMIBASE_AUDIT_ALERT_EMAIL ? { auditAlertEmail: env.KUMIBASE_AUDIT_ALERT_EMAIL } : {}),
    version: env.KUMIBASE_VERSION ?? "0.0.1",
    ...(env.LOGS ? { auditArchive: createR2AuditArchive(env.LOGS) } : {}),
  });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContextLike): Promise<Response> {
    const execution = beginRuntimeExecution("http");
    const sink = createR2RuntimeLogSink(env.LOGS);
    const diagnostic = createSinkDiagnosticReporter(sink, execution, (work) => ctx.waitUntil(work));
    let problemBaseUrl = new URL(request.url).origin;
    let response: Response;
    let threw = false;
    try {
      const baseUrl = env.KUMIBASE_BASE_URL ?? problemBaseUrl;
      const configured = new URL(baseUrl);
      if (configured.protocol !== "http:" && configured.protocol !== "https:") throw new Error("invalid public URL");
      problemBaseUrl = configured.origin;
      const app = await appFor(env, baseUrl, ctx, diagnostic);
      response = await app.http.fetch(request);
    } catch {
      threw = true;
      // Configuration/initialization errors get the same safe Problem Details identity as runtime logs.
      const language = requestLanguage(request.headers.get("accept-language"));
      const body = makeProblem(problemBaseUrl, 500, "internal_error", language);
      diagnostic({ event: "http_exception", level: "error", correlationId: body.instance });
      response = Response.json(body, { status: 500, headers: problemHeadersFor(language) });
    }
    ctx.waitUntil(recordHttpExecution({ sink, execution, request, response, threw }));
    return response;
  },

  /** Cron Triggers: 監査ログの封印の取りこぼしを拾う(ADR-0006) */
  async scheduled(_controller: unknown, env: Env, ctx: ExecutionContextLike): Promise<void> {
    const execution = beginRuntimeExecution("scheduled");
    const sink = createR2RuntimeLogSink(env.LOGS);
    const diagnostic = createSinkDiagnosticReporter(sink, execution, (work) => ctx.waitUntil(work));
    let threw = false;
    try {
      const app = await appFor(env, env.KUMIBASE_BASE_URL ?? "http://localhost", ctx, diagnostic);
      await app.monitor();
    } catch {
      threw = true;
      // The original exception may contain SQL, a destination or a secret. Do not rethrow its text.
      throw new Error(`scheduled_execution_failed:${execution.executionId}`);
    } finally {
      ctx.waitUntil(recordScheduledExecution({ sink, execution, threw }));
    }
  },
};
