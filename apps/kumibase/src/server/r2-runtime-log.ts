import type { RuntimeLogSink } from "./runtime-log-sink.ts";
import { httpLogEvent, scheduledLogEvent, type RuntimeExecution } from "./runtime-log.ts";
export { beginRuntimeExecution, MAX_RUNTIME_LOG_BYTES, type RuntimeExecution } from "./runtime-log.ts";
export type { RuntimeLogBucket } from "./r2-runtime-log-sink.ts";

export async function recordHttpExecution(input: {
  sink: RuntimeLogSink;
  execution: RuntimeExecution;
  request: Request;
  response: Response;
  threw?: boolean;
}): Promise<void> {
  const record = await httpLogEvent(input);
  await input.sink.write(
    record,
    input.response.status >= 500 ? "error" : input.response.status >= 400 ? "warn" : "info",
  );
}
export async function recordScheduledExecution(input: {
  sink: RuntimeLogSink;
  execution: RuntimeExecution;
  threw: boolean;
}): Promise<void> {
  await input.sink.write(scheduledLogEvent(input.execution, input.threw), input.threw ? "error" : "info");
}
