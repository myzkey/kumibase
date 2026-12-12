import type { RuntimeLogOutput } from "./console-runtime-log.ts";
import { safeNodeError } from "./node-log-error.ts";
import { createNodeLogStore, type NodeLogOptions } from "./node-log-store.ts";
import { encodeRuntimeLog, isRuntimeLogId, type RuntimeLogSink } from "./runtime-log-sink.ts";

/** Concrete Node adapter: the composition root chooses stdout/files, limits and emergency output. */
export async function createNodeLogSink(
  options: NodeLogOptions,
  output: RuntimeLogOutput = (line, level) => {
    (level === "info" ? process.stdout : process.stderr).write(line + "\n");
  },
): Promise<RuntimeLogSink> {
  const files = await createNodeLogStore(options);
  let failedWrites = 0;
  const outputSafely: RuntimeLogOutput = (line, level) => {
    try {
      output(line, level);
    } catch {
      /* Collector failure must not change business responses. */
    }
  };
  return {
    async write(record, level) {
      const line = encodeRuntimeLog(record, level);
      outputSafely(line, level);
      if (!files) return;
      try {
        await files.write(line);
      } catch (error) {
        failedWrites++;
        outputSafely(
          JSON.stringify({
            schemaVersion: 1,
            event: "runtime_log_write_failed",
            level: "error",
            failures: failedWrites,
            ...(isRuntimeLogId(record.executionId) ? { executionId: record.executionId } : {}),
            ...(isRuntimeLogId(record.correlationId) ? { correlationId: record.correlationId } : {}),
            startedAt: new Date().toISOString(),
            ...safeNodeError(error),
          }),
          "error",
        );
      }
    },
    async flush() {
      await files?.flush();
      return { failedWrites };
    },
    async cleanup() {
      await files?.cleanup();
    },
    async close() {
      await files?.close();
    },
  };
}
