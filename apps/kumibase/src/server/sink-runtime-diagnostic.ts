import type { RuntimeDiagnosticReporter } from "./runtime-diagnostic.ts";
import { isRuntimeLogId, type RuntimeLogSink } from "./runtime-log-sink.ts";
import type { RuntimeExecution } from "./runtime-log.ts";

/** Scoped to one Worker execution; scheduling is injected, never cached across requests. */
export function createSinkDiagnosticReporter(
  sink: RuntimeLogSink,
  execution: RuntimeExecution,
  schedule: (work: Promise<void>) => void,
): RuntimeDiagnosticReporter {
  return (diagnostic) => {
    schedule(
      sink.write(
        {
          schemaVersion: 1,
          event: diagnostic.event,
          executionId: execution.executionId,
          correlationId:
            diagnostic.correlationId && isRuntimeLogId(diagnostic.correlationId)
              ? diagnostic.correlationId
              : execution.executionId,
          startedAt: new Date().toISOString(),
        },
        diagnostic.level,
      ),
    );
  };
}
