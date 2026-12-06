import type {
  D1Database as RuntimeD1Database,
  ExecutionContext,
  R2Bucket as RuntimeR2Bucket,
} from "@cloudflare/workers-types";

// 生成された束縛が参照する D1/R2 の型だけを共有する。Workers の Request/Response を Node・画面側へ広げない。
declare global {
  type D1Database = RuntimeD1Database;
  type R2Bucket = RuntimeR2Bucket;
}
export type WorkerEnv = Omit<WorkerBindings, "LOGS"> &
  Partial<Pick<WorkerBindings, "LOGS">> & {
    BETTER_AUTH_SECRET?: string;
    KUMIBASE_SETUP_TOKEN?: string;
    KUMIBASE_PERSONNEL_KEY?: string;
    KUMIBASE_BASE_URL?: string;
    KUMIBASE_VERSION?: string;
    KUMIBASE_MAIL_URL?: string;
    KUMIBASE_MAIL_TOKEN?: string;
    KUMIBASE_MAIL_FROM?: string;
    KUMIBASE_AUDIT_ALERT_EMAIL?: string;
    KUMIBASE_WEBHOOK_HOSTS?: string;
  };
export type WorkerContext = Pick<ExecutionContext, "waitUntil">;
