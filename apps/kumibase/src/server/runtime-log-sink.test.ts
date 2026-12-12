import { afterEach, expect, it, vi } from "vitest";

import { createNodeRuntimeLog } from "./node-runtime-log.ts";
import { recordHttpExecution, recordScheduledExecution } from "./r2-runtime-log.ts";
import {
  encodeRuntimeLog,
  type RuntimeLogLevel,
  type RuntimeLogRecord,
  type RuntimeLogSink,
} from "./runtime-log-sink.ts";
import { beginRuntimeExecution, httpLogEvent } from "./runtime-log.ts";
import { createSinkDiagnosticReporter } from "./sink-runtime-diagnostic.ts";

afterEach(() => vi.restoreAllMocks());
function memorySink() {
  const records: { record: RuntimeLogRecord; level: RuntimeLogLevel }[] = [];
  const sink: RuntimeLogSink = {
    async write(record, level) {
      records.push({ record: structuredClone(record), level });
    },
  };
  return { records, sink };
}
it("runs Node with only an injected memory sink, preserving correlation and sanitizing before output", async () => {
  const error = vi.spyOn(console, "error"),
    info = vi.spyOn(console, "info"),
    warn = vi.spyOn(console, "warn");
  const { records, sink } = memorySink(),
    log = createNodeRuntimeLog(sink);
  const response = await log.fetch(
    new Request("http://example.test/api/health?secret=private-query", {
      headers: { authorization: "Bearer private-token" },
    }),
    () => {
      log.background(async () => {
        throw new Error("private SQL/password");
      });
      return new Response("private-response");
    },
  );
  expect(await response.text()).toBe("private-response");
  await log.close();
  expect(records.find(({ record }) => record.event === "http")?.record.executionId).toBe(
    response.headers.get("x-request-id"),
  );
  expect(records.find(({ record }) => record.event === "background")?.record.parentExecutionId).toBe(
    response.headers.get("x-request-id"),
  );
  expect(JSON.stringify(records)).not.toMatch(/private-query|private-token|private-response|private SQL|example\.test/);
  expect(error).not.toHaveBeenCalled();
  expect(info).not.toHaveBeenCalled();
  expect(warn).not.toHaveBeenCalled();
});
it("runs Worker HTTP and scheduled recording against the same port without R2 or console", async () => {
  const consoleError = vi.spyOn(console, "error"),
    { records, sink } = memorySink();
  const execution = beginRuntimeExecution("http");
  await recordHttpExecution({
    sink,
    execution,
    request: new Request("https://test/api/health"),
    response: new Response("private", { status: 500 }),
  });
  await recordScheduledExecution({ sink, execution: beginRuntimeExecution("scheduled"), threw: true });
  expect(records.map(({ record, level }) => [record.event, level])).toEqual([
    ["http", "error"],
    ["scheduled", "error"],
  ]);
  expect(consoleError).not.toHaveBeenCalled();
});
it("keeps Worker diagnostic scheduling and request identity scoped to each injected instance", async () => {
  const first = memorySink(),
    second = memorySink(),
    tasks: Promise<void>[] = [];
  const firstExecution = beginRuntimeExecution("http"),
    secondExecution = beginRuntimeExecution("http");
  const reportFirst = createSinkDiagnosticReporter(first.sink, firstExecution, (work) => {
    tasks.push(work);
  });
  const reportSecond = createSinkDiagnosticReporter(second.sink, secondExecution, (work) => {
    tasks.push(work);
  });
  reportFirst({
    event: "http_exception",
    level: "error",
    error: new Error("private SQL"),
    correlationId: "private-forged-id",
  });
  reportSecond({ event: "authentication_diagnostic", level: "warn" });
  await Promise.all(tasks);
  expect(first.records[0]?.record).toMatchObject({
    executionId: firstExecution.executionId,
    correlationId: firstExecution.executionId,
  });
  expect(second.records[0]?.record.executionId).toBe(secondExecution.executionId);
  expect(JSON.stringify(first.records)).not.toMatch(/private SQL|private-forged/);
  expect(tasks).toHaveLength(2);
});
it("leaves business responses intact when a custom injected sink fails", async () => {
  const log = createNodeRuntimeLog({
    async write() {
      throw new Error("private-storage-detail");
    },
  });
  const response = await log.fetch(
    new Request("http://test/api/health"),
    () => new Response("business result", { status: 201 }),
  );
  expect(response.status).toBe(201);
  expect(await response.text()).toBe("business result");
  expect((await log.flush()).failedWrites).toBe(1);
  await log.close();
});
it("forwards lifecycle hooks to the injected sink and drains pending writes before close", async () => {
  let release!: () => void;
  const completed: string[] = [],
    pending = new Promise<void>((done) => {
      release = done;
    });
  const log = createNodeRuntimeLog({
    async write() {
      await pending;
      completed.push("write");
    },
    async flush() {
      completed.push("flush");
      return { failedWrites: 0 };
    },
    async cleanup() {
      completed.push("cleanup");
    },
    async close() {
      completed.push("close");
    },
  });
  log.started(8080);
  const closing = log.close();
  expect(completed).toEqual([]);
  release();
  await closing;
  expect(completed).toEqual(["write", "close"]);
  await log.flush();
  await log.cleanup();
  expect(completed.slice(-2)).toEqual(["flush", "cleanup"]);
});
it("projects only approved record fields before serialization so adapter extensions cannot expose payloads", async () => {
  const record = await httpLogEvent({
    execution: beginRuntimeExecution("http"),
    request: new Request("https://test/api/health"),
    response: new Response(),
  });
  const extended = {
    ...record,
    request: { authorization: "private-token" },
    password: "private-password",
    body: "private-body",
  };
  expect(encodeRuntimeLog(extended, "info")).not.toMatch(/private-|authorization|password|body/);
  expect(JSON.parse(encodeRuntimeLog(record))).toMatchObject({ event: "http", status: 200 });
});
