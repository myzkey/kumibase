import type { R2Object } from "@cloudflare/workers-types";

import { consoleRuntimeLogOutput, type RuntimeLogOutput } from "./console-runtime-log.ts";
import { encodeRuntimeLog, isRuntimeLogId, type RuntimeLogSink, type RuntimeLogRecord } from "./runtime-log-sink.ts";
import { MAX_RUNTIME_LOG_BYTES } from "./runtime-log.ts";

/** Narrow capability port; production supplies the generated LOGS R2 binding. */
export type RuntimeLogBucket = {
  put(
    key: string,
    value: string,
    options: { onlyIf: { etagDoesNotMatch: string }; httpMetadata: { contentType: string; cacheControl: string } },
  ): Promise<Pick<R2Object, "key"> | null>;
};
async function write(
  bucket: RuntimeLogBucket | undefined,
  event: RuntimeLogRecord,
  output: RuntimeLogOutput,
): Promise<void> {
  if (!bucket) return;
  let failure = "r2_put_failed";
  try {
    const payload = encodeRuntimeLog(event);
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
  } catch (error) {
    if (error instanceof Error && error.message === "runtime_log_record_too_large") failure = "payload_too_large";
    output(
      JSON.stringify({
        event: "runtime_log_write_failed",
        ...(isRuntimeLogId(event.executionId) ? { executionId: event.executionId } : {}),
        kind: event.event,
        failure,
      }),
      "error",
    );
    // Reject waitUntil as well as emitting a safe operational error; do not report a stored event.
    // oxlint-disable-next-line preserve-caught-error -- Provider errors can contain credentials; never propagate them to runtime logs.
    throw new Error("runtime_log_write_failed");
  }
}

export function createR2RuntimeLogSink(
  bucket: RuntimeLogBucket | undefined,
  output: RuntimeLogOutput = consoleRuntimeLogOutput,
): RuntimeLogSink {
  const safeOutput: RuntimeLogOutput = (line, level) => {
    try {
      output(line, level);
    } catch {
      /* R2 storage remains independent of console availability. */
    }
  };
  return {
    async write(record, level) {
      if (record.event !== "http" && record.event !== "scheduled") {
        safeOutput(encodeRuntimeLog(record, level), level);
        return;
      }
      if (record.event === "http" && record.status !== undefined && record.status >= 500)
        safeOutput(
          JSON.stringify({
            event: "worker_http_failed",
            executionId: record.executionId,
            correlationId: record.correlationId,
            status: record.status,
            outcome: record.outcome,
          }),
          "error",
        );
      if (record.event === "scheduled" && record.outcome === "exception")
        safeOutput(JSON.stringify({ event: "worker_scheduled_failed", executionId: record.executionId }), "error");
      await write(bucket, record, safeOutput);
    },
  };
}
