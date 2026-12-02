import type { R2Object } from "@cloudflare/workers-types";

import { problemMessages } from "../api/problem-messages.ts";
import { findRouteContract } from "./route-contract.ts";

/** Narrow capability port; production supplies the generated LOGS R2 binding. */
export type RuntimeLogBucket = {
  put(
    key: string,
    value: string,
    options: { onlyIf: { etagDoesNotMatch: string }; httpMetadata: { contentType: string; cacheControl: string } },
  ): Promise<Pick<R2Object, "key"> | null>;
};
export const MAX_RUNTIME_LOG_BYTES = 4096;
const MAX_PROBLEM_BYTES = 4096;
const PROBLEM_READ_TIMEOUT_MS = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const problemId = (value: unknown): string | null =>
  typeof value === "string" && value.startsWith("urn:uuid:") && UUID.test(value.slice(9)) ? value : null;
function classifyRoute(request: Request): string {
  const path = new URL(request.url).pathname;
  if (path.startsWith("/api/auth/")) return "authentication";
  const contract = findRouteContract(request.method, path);
  return contract ? (contract.operationId ?? "known_api") : path.startsWith("/api/") ? "unmatched_api" : "other";
}
const method = (request: Request) =>
  ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(request.method) ? request.method : "OTHER";
export type RuntimeExecution = {
  readonly event: "http" | "scheduled";
  readonly executionId: string;
  readonly startedAt: string;
  readonly startedMonotonicMs: number;
};
export function beginRuntimeExecution(event: RuntimeExecution["event"]): RuntimeExecution {
  return {
    event,
    executionId: crypto.randomUUID(),
    startedAt: new Date().toISOString(),
    startedMonotonicMs: performance.now(),
  };
}

/** Read only bounded Problem Details identity; no message, stack, body or header is retained. */
async function identityFromProblem(response: Response): Promise<{ instance: string | null; code: string | null }> {
  const empty = { instance: null, code: null };
  if (
    response.status < 400 ||
    response.headers.get("content-type")?.split(";")[0]?.trim() !== "application/problem+json"
  )
    return empty;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    reader = response.clone().body?.getReader();
    if (!reader) return empty;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("problem_read_timeout")), PROBLEM_READ_TIMEOUT_MS);
    });
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), timeout]);
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PROBLEM_BYTES) return empty;
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const payload: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!payload || typeof payload !== "object" || !("status" in payload) || payload.status !== response.status)
      return empty;
    return {
      instance: "instance" in payload ? problemId(payload.instance) : null,
      code:
        "code" in payload && typeof payload.code === "string" && Object.hasOwn(problemMessages, payload.code)
          ? payload.code
          : null,
    };
  } catch {
    return empty;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    // A tee branch cancellation may await the original response consumer; do not block logging on it.
    void reader?.cancel().catch(() => undefined);
  }
}
export type RuntimeLogEvent = {
  schemaVersion: 1;
  event: "http" | "scheduled";
  executionId: string;
  correlationId: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  outcome: "ok" | "client_error" | "server_error" | "exception";
  method?: string;
  route?: string;
  status?: number;
  problemCode?: string;
};
const completed = (execution: RuntimeExecution) => ({
  schemaVersion: 1 as const,
  event: execution.event,
  executionId: execution.executionId,
  startedAt: execution.startedAt,
  finishedAt: new Date().toISOString(),
  durationMs: Math.max(0, Math.round(performance.now() - execution.startedMonotonicMs)),
});
async function write(bucket: RuntimeLogBucket | undefined, event: RuntimeLogEvent): Promise<void> {
  if (!bucket) return;
  let failure = "r2_put_failed";
  try {
    const payload = JSON.stringify(event);
    if (new TextEncoder().encode(payload).byteLength > MAX_RUNTIME_LOG_BYTES) {
      failure = "payload_too_large";
      throw new Error(failure);
    }
    const key = `runtime/v1/${event.startedAt.slice(0, 10).replaceAll("-", "/")}/${event.event}/${event.executionId}.json`;
    const stored = await bucket.put(key, payload, {
      onlyIf: { etagDoesNotMatch: "*" },
      httpMetadata: { contentType: "application/json; charset=utf-8", cacheControl: "private, no-store" },
    });
    if (!stored) {
      failure = "r2_key_conflict";
      throw new Error(failure);
    }
  } catch {
    console.error(
      JSON.stringify({ event: "runtime_log_write_failed", executionId: event.executionId, kind: event.event, failure }),
    );
    // Reject waitUntil as well as emitting a safe operational error; do not report a stored event.
    throw new Error("runtime_log_write_failed");
  }
}
export async function recordHttpExecution(input: {
  bucket: RuntimeLogBucket | undefined;
  execution: RuntimeExecution;
  request: Request;
  response: Response;
  threw?: boolean;
}): Promise<void> {
  const timing = completed(input.execution);
  const problem = await identityFromProblem(input.response);
  const record: RuntimeLogEvent = {
    ...timing,
    correlationId: problem.instance ?? input.execution.executionId,
    ...(problem.code === null ? {} : { problemCode: problem.code }),
    outcome: input.threw
      ? "exception"
      : input.response.status >= 500
        ? "server_error"
        : input.response.status >= 400
          ? "client_error"
          : "ok",
    method: method(input.request),
    route: classifyRoute(input.request),
    status: input.response.status,
  };
  if (input.response.status >= 500)
    console.error(
      JSON.stringify({
        event: "worker_http_failed",
        executionId: record.executionId,
        correlationId: record.correlationId,
        status: record.status,
        outcome: record.outcome,
      }),
    );
  await write(input.bucket, record);
}
export async function recordScheduledExecution(input: {
  bucket: RuntimeLogBucket | undefined;
  execution: RuntimeExecution;
  threw: boolean;
}): Promise<void> {
  const record: RuntimeLogEvent = {
    ...completed(input.execution),
    correlationId: input.execution.executionId,
    outcome: input.threw ? "exception" : "ok",
  };
  if (input.threw) console.error(JSON.stringify({ event: "worker_scheduled_failed", executionId: record.executionId }));
  await write(input.bucket, record);
}
