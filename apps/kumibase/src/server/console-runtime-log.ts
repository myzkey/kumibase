import type { RuntimeDiagnosticReporter } from "./runtime-diagnostic.ts";
import { encodeRuntimeLog, isRuntimeLogId, type RuntimeLogLevel, type RuntimeLogSink } from "./runtime-log-sink.ts";

export type RuntimeLogOutput = (line: string, level: RuntimeLogLevel) => void;
export const consoleRuntimeLogOutput: RuntimeLogOutput = (line, level) => {
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  // oxlint-disable-next-line no-console -- This adapter owns informational console output.
  else console.info(line);
};
export function createConsoleRuntimeLogSink(output: RuntimeLogOutput = consoleRuntimeLogOutput): RuntimeLogSink {
  return {
    async write(record, level) {
      output(encodeRuntimeLog(record, level), level);
    },
  };
}
/** Default wiring belongs at composition, not in HTTP/monitoring logic. Error text is deliberately omitted. */
export function createConsoleDiagnosticReporter(
  output: RuntimeLogOutput = consoleRuntimeLogOutput,
): RuntimeDiagnosticReporter {
  const sink = createConsoleRuntimeLogSink(output);
  return (diagnostic) => {
    const id = crypto.randomUUID();
    void sink
      .write(
        {
          schemaVersion: 1,
          event: diagnostic.event,
          executionId: id,
          correlationId:
            diagnostic.correlationId && isRuntimeLogId(diagnostic.correlationId) ? diagnostic.correlationId : id,
          startedAt: new Date().toISOString(),
        },
        diagnostic.level,
      )
      .catch(() => undefined);
  };
}
