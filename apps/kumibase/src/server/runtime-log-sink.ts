import type { RuntimeDiagnostic } from "./runtime-diagnostic.ts";
import { MAX_RUNTIME_LOG_BYTES, type RuntimeLogEvent } from "./runtime-log.ts";

export type RuntimeLogLevel = "info" | "warn" | "error";
export type RuntimeLifecycle =
  | "server_started"
  | "setup_required"
  | "temporary_secret"
  | "database_role_bypasses_rls"
  | "startup_failed"
  | "process_failed"
  | "shutdown_started"
  | "shutdown_finished"
  | "shutdown_timeout";
/** Only normalized, non-sensitive data crosses the output port. Raw errors/requests never reach a sink. */
export type RuntimeLogRecord = {
  readonly schemaVersion: 1;
  readonly event:
    | RuntimeLogEvent["event"]
    | RuntimeDiagnostic["event"]
    | RuntimeLifecycle
    | "background"
    | "background_failed"
    | "scheduled_failed"
    | "runtime_log_write_failed"
    | "runtime_log_encoding_failed"
    | "runtime_log_cleanup_failed";
  readonly executionId: string;
  readonly correlationId: string;
  readonly startedAt: string;
  readonly finishedAt?: string;
  readonly durationMs?: number;
  readonly outcome?: RuntimeLogEvent["outcome"];
  readonly parentExecutionId?: string;
  readonly method?: string;
  readonly route?: string;
  readonly status?: number;
  readonly problemCode?: string;
  readonly port?: number;
  readonly errorKinds?: readonly string[];
  readonly errorCodes?: readonly string[];
  readonly errorFrames?: readonly string[];
  readonly errorFingerprint?: string;
};
export interface RuntimeLogSink {
  write(record: RuntimeLogRecord, level: RuntimeLogLevel): Promise<void>;
  flush?(): Promise<{ failedWrites: number }>;
  cleanup?(): Promise<void>;
  close?(): Promise<void>;
}
const KEYS = [
  "schemaVersion",
  "event",
  "executionId",
  "correlationId",
  "startedAt",
  "finishedAt",
  "durationMs",
  "outcome",
  "parentExecutionId",
  "method",
  "route",
  "status",
  "problemCode",
  "port",
  "errorKinds",
  "errorCodes",
  "errorFrames",
  "errorFingerprint",
] as const;
export function encodeRuntimeLog(record: RuntimeLogRecord, level?: RuntimeLogLevel): string {
  const projected = Object.fromEntries(
    KEYS.filter((key) => record[key] !== undefined).map((key) => [key, record[key]]),
  );
  const line = JSON.stringify({ ...projected, ...(level ? { level } : {}) });
  if (new TextEncoder().encode(line).byteLength > MAX_RUNTIME_LOG_BYTES)
    throw new Error("runtime_log_record_too_large");
  return line;
}
export const isRuntimeLogId = (id: string) =>
  /^(?:urn:uuid:)?[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
