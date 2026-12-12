import { AsyncLocalStorage } from "node:async_hooks";

import { requestLanguage } from "../i18n/locale.ts";
import { safeNodeError } from "./node-log-error.ts";
import { makeProblem, problemHeadersFor } from "./problem.ts";
import type { RuntimeDiagnostic } from "./runtime-diagnostic.ts";
import {
  isRuntimeLogId,
  type RuntimeLogSink,
  type RuntimeLogRecord,
  type RuntimeLogLevel,
  type RuntimeLifecycle,
} from "./runtime-log-sink.ts";
import { beginRuntimeExecution, httpLogEvent, type RuntimeExecution } from "./runtime-log.ts";

export { safeNodeError } from "./node-log-error.ts";

type Context = { execution: RuntimeExecution; correlationId?: string };
export function createNodeRuntimeLog(sink: RuntimeLogSink) {
  const contexts = new AsyncLocalStorage<Context>();
  const pending = new Set<Promise<unknown>>();
  let failedWrites = 0;
  const track = (work: Promise<unknown>) => {
    pending.add(work);
    void work.then(
      () => pending.delete(work),
      () => pending.delete(work),
    );
  };
  const emit = (record: RuntimeLogRecord, level: RuntimeLogLevel) => {
    try {
      track(
        sink.write(record, level).catch(() => {
          failedWrites++;
        }),
      );
    } catch {
      failedWrites++;
    }
  };
  const operational = (event: RuntimeLogRecord["event"], level: RuntimeLogLevel, extra: object = {}) => {
    const context = contexts.getStore(),
      id = context?.execution.executionId ?? crypto.randomUUID(),
      now = new Date().toISOString();
    emit(
      {
        schemaVersion: 1,
        event,
        executionId: id,
        correlationId: context?.correlationId ?? id,
        startedAt: now,
        ...extra,
      },
      level,
    );
  };
  const diagnostic = (input: RuntimeDiagnostic) => {
    if (input.correlationId && isRuntimeLogId(input.correlationId)) {
      const context = contexts.getStore();
      if (context) context.correlationId = input.correlationId;
    }
    operational(input.event, input.level, input.error === undefined ? {} : safeNodeError(input.error));
  };
  const runTask = (event: "background" | "scheduled", task: () => Promise<unknown>) => {
    const parent = contexts.getStore(),
      execution = beginRuntimeExecution("scheduled");
    const work = contexts.run({ execution }, async () => {
      let failed = false;
      try {
        await task();
      } catch (error) {
        failed = true;
        operational(`${event}_failed`, "error", safeNodeError(error));
      } finally {
        emit(
          {
            schemaVersion: 1,
            event,
            executionId: execution.executionId,
            correlationId: execution.executionId,
            ...(parent ? { parentExecutionId: parent.execution.executionId } : {}),
            startedAt: execution.startedAt,
            finishedAt: new Date().toISOString(),
            durationMs: Math.max(0, Math.round(performance.now() - execution.startedMonotonicMs)),
            outcome: failed ? "exception" : "ok",
          },
          failed ? "error" : "info",
        );
      }
    });
    track(work);
    return work;
  };
  return {
    diagnostic,
    requestId: () => contexts.getStore()?.execution.executionId ?? crypto.randomUUID(),
    started(port: number) {
      operational("server_started", "info", { port });
    },
    lifecycle(event: RuntimeLifecycle, level: RuntimeLogLevel = "info", error?: unknown) {
      operational(event, level, error === undefined ? {} : safeNodeError(error));
    },
    background(task: () => Promise<unknown>) {
      void runTask("background", task);
    },
    scheduled(task: () => Promise<unknown>) {
      return runTask("scheduled", task);
    },
    async fetch(request: Request, handler: (request: Request) => Response | Promise<Response>): Promise<Response> {
      const execution = beginRuntimeExecution("http");
      return contexts.run({ execution }, async () => {
        let response: Response,
          threw = false;
        try {
          response = await handler(request);
        } catch (error) {
          threw = true;
          const language = requestLanguage(request.headers.get("accept-language")),
            body = makeProblem(new URL(request.url).origin, 500, "internal_error", language);
          diagnostic({ event: "http_exception", level: "error", error, correlationId: body.instance });
          response = Response.json(body, { status: 500, headers: problemHeadersFor(language) });
        }
        const headers = new Headers(response.headers);
        headers.set("X-Request-ID", execution.executionId);
        const result = new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
        const logging = httpLogEvent({ execution, request, response: result, threw })
          .then((record) => {
            emit(record, record.status! >= 500 ? "error" : record.status! >= 400 ? "warn" : "info");
          })
          .catch((error: unknown) => operational("runtime_log_encoding_failed", "error", safeNodeError(error)));
        track(logging);
        return result;
      });
    },
    async flush() {
      while (pending.size) await Promise.allSettled(pending);
      const stored = await sink.flush?.();
      return { failedWrites: failedWrites + (stored?.failedWrites ?? 0) };
    },
    async cleanup() {
      try {
        await sink.cleanup?.();
      } catch (error) {
        operational("runtime_log_cleanup_failed", "error", safeNodeError(error));
      }
    },
    async close() {
      while (pending.size) await Promise.allSettled(pending);
      await sink.close?.();
    },
  };
}
