import { Miniflare } from "miniflare";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createR2RuntimeLogSink } from "./r2-runtime-log-sink.ts";
import {
  beginRuntimeExecution,
  MAX_RUNTIME_LOG_BYTES,
  recordHttpExecution,
  recordScheduledExecution,
  type RuntimeExecution,
  type RuntimeLogBucket,
} from "./r2-runtime-log.ts";

let mf: Miniflare;
let bucket: RuntimeLogBucket;
const instance = "urn:uuid:63ac0489-913c-45fc-8178-5b3de598bf67";
const problem = (status: number, extra: Record<string, unknown> = {}) =>
  Response.json(
    { status, code: "internal_error", instance, detail: "confidential-detail", ...extra },
    {
      status,
      headers: { "content-type": "application/problem+json" },
    },
  );
const key = (execution: RuntimeExecution) =>
  `runtime/v1/${execution.startedAt.slice(0, 10).replaceAll("-", "/")}/${execution.event}/${execution.executionId}.json`;
async function stored(execution: RuntimeExecution) {
  const object = await (await mf.getR2Bucket("LOGS")).get(key(execution));
  expect(object).not.toBeNull();
  return { text: await object!.text(), metadata: object!.httpMetadata };
}
async function http(
  response = new Response("private response"),
  request = new Request("https://example.test/api/setup"),
  threw = false,
) {
  const execution = beginRuntimeExecution("http");
  await recordHttpExecution({ sink: createR2RuntimeLogSink(bucket), execution, request, response, threw });
  return { execution, ...(await stored(execution)) };
}
beforeAll(async () => {
  mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('ok'); } }",
    r2Buckets: ["LOGS"],
  });
  bucket = await mf.getR2Bucket("LOGS");
});
afterAll(async () => mf.dispose());
beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

describe("bounded private R2 execution events", () => {
  it("stores HTTP success using canonical route only, without either body, query, headers or person data", async () => {
    const response = new Response("response-secret");
    const { execution, text, metadata } = await http(
      response,
      new Request("https://example.test/api/employees/private-person@example.test/personnel?token=query-secret", {
        headers: { authorization: "Bearer auth-secret", cookie: "cookie-secret" },
      }),
    );
    expect(JSON.parse(text)).toMatchObject({
      schemaVersion: 1,
      event: "http",
      executionId: execution.executionId,
      correlationId: execution.executionId,
      status: 200,
      outcome: "ok",
      method: "GET",
      route: "personnel",
    });
    expect(text).not.toMatch(
      /private-person|example\.test|response-secret|query-secret|auth-secret|cookie-secret|authorization/,
    );
    expect(new TextEncoder().encode(text).byteLength).toBeLessThanOrEqual(MAX_RUNTIME_LOG_BYTES);
    expect(metadata).toMatchObject({
      contentType: "application/json; charset=utf-8",
      cacheControl: "private, no-store",
    });
    expect(response.bodyUsed).toBe(false);
  });
  it.each([
    [403, "client_error", "forbidden"],
    [500, "server_error", "internal_error"],
  ] as const)("records %s with safe known problem identity", async (status, outcome, code) => {
    const response = problem(status, { code });
    const { text } = await http(response);
    expect(JSON.parse(text)).toMatchObject({ status, outcome, problemCode: code, correlationId: instance });
    expect(text).not.toContain("confidential-detail");
    expect(response.bodyUsed).toBe(false);
    expect(await response.json()).toMatchObject({ detail: "confidential-detail" });
    expect(vi.mocked(console.error).mock.calls.length).toBe(status === 500 ? 1 : 0);
  });
  it("distinguishes an outer exception from a handled 500", async () => {
    const { text } = await http(problem(500), undefined, true);
    expect(JSON.parse(text)).toMatchObject({ outcome: "exception", status: 500, problemCode: "internal_error" });
  });
  it.each(["constructor", "toString", "unknown-secret@example.test"])(
    "does not trust unknown or inherited code %s",
    async (code) => {
      const { execution, text } = await http(problem(400, { code, instance: "https://private.test/identity" }));
      expect(JSON.parse(text)).toMatchObject({ correlationId: execution.executionId });
      expect(JSON.parse(text)).not.toHaveProperty("problemCode");
      expect(text).not.toMatch(/private\.test|unknown-secret|constructor|toString/);
    },
  );
  it.each(["oversize", "invalid-json", "wrong-status", "wrong-content-type"])(
    "bounds and rejects untrusted Problem Details: %s",
    async (kind) => {
      const response =
        kind === "oversize"
          ? problem(500, { detail: "x".repeat(20_000) })
          : kind === "invalid-json"
            ? new Response("broken", { status: 500, headers: { "content-type": "application/problem+json" } })
            : kind === "wrong-status"
              ? problem(500, { status: 400 })
              : new Response("secret", { status: 500 });
      const { execution, text } = await http(response);
      expect(JSON.parse(text)).toMatchObject({ correlationId: execution.executionId });
      expect(JSON.parse(text)).not.toHaveProperty("problemCode");
      expect(new TextEncoder().encode(text).byteLength).toBeLessThanOrEqual(MAX_RUNTIME_LOG_BYTES);
      await response.text();
    },
  );
  it("does not wait indefinitely for a never-ending problem stream", async () => {
    const response = new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode("{"));
        },
      }),
      { status: 500, headers: { "content-type": "application/problem+json" } },
    );
    const { execution, text } = await http(response);
    expect(JSON.parse(text)).toMatchObject({ correlationId: execution.executionId });
    void response.body!.cancel();
  });
  it("bounds a slow 400 identity read while leaving the eventual response body intact", async () => {
    const body = JSON.stringify({ status: 400, code: "forbidden", instance, detail: "private-slow-detail" });
    const response = new Response(
      new ReadableStream({
        start(controller) {
          setTimeout(() => {
            controller.enqueue(new TextEncoder().encode(body));
            controller.close();
          }, 250);
        },
      }),
      { status: 400, headers: { "content-type": "application/problem+json" } },
    );
    const { execution, text } = await http(response);
    expect(JSON.parse(text)).toMatchObject({ correlationId: execution.executionId, outcome: "client_error" });
    expect(JSON.parse(text)).not.toHaveProperty("problemCode");
    expect(response.status).toBe(400);
    expect(await response.text()).toBe(body);
    expect(text).not.toContain("private-slow-detail");
  });
  it("classifies unmatched/auth paths and methods without persisting their variable contents", async () => {
    const first = await http(
      new Response(),
      new Request(`https://test/api/${"private".repeat(1000)}?secret=hidden`, { method: "CUSTOM" }),
    );
    expect(JSON.parse(first.text)).toMatchObject({ route: "unmatched_api", method: "OTHER" });
    expect(first.text).not.toMatch(/private|hidden/);
    expect(
      JSON.parse((await http(new Response(), new Request("https://test/api/auth/secret-user"))).text),
    ).toMatchObject({ route: "authentication" });
    expect(JSON.parse((await http(new Response(), new Request("https://test/secret-user"))).text)).toMatchObject({
      route: "other",
    });
  });
  it.each([false, true])("records scheduled execution, failed=%s", async (threw) => {
    const execution = beginRuntimeExecution("scheduled");
    await recordScheduledExecution({ sink: createR2RuntimeLogSink(bucket), execution, threw });
    expect(JSON.parse((await stored(execution)).text)).toMatchObject({
      event: "scheduled",
      outcome: threw ? "exception" : "ok",
      correlationId: execution.executionId,
    });
    expect(JSON.parse((await stored(execution)).text)).not.toHaveProperty("route");
  });
  it("does not require an R2 binding", async () => {
    await expect(
      recordHttpExecution({
        sink: createR2RuntimeLogSink(undefined),
        execution: beginRuntimeExecution("http"),
        request: new Request("https://test/"),
        response: new Response(),
      }),
    ).resolves.toBeUndefined();
    await expect(
      recordScheduledExecution({
        sink: createR2RuntimeLogSink(undefined),
        execution: beginRuntimeExecution("scheduled"),
        threw: true,
      }),
    ).resolves.toBeUndefined();
  });
  it("concurrent executions have unique immutable keys; duplicate execution cannot overwrite", async () => {
    const executions = await Promise.all(Array.from({ length: 20 }, async () => (await http()).execution));
    expect(new Set(executions.map(key)).size).toBe(20);
    const execution = executions[0]!;
    const original = (await stored(execution)).text;
    await expect(
      recordHttpExecution({
        sink: createR2RuntimeLogSink(bucket),
        execution,
        request: new Request("https://test/"),
        response: new Response("replacement", { status: 201 }),
      }),
    ).rejects.toThrow("runtime_log_write_failed");
    expect((await stored(execution)).text).toBe(original);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("r2_key_conflict"));
  });
  it("rejects failed persistence with only a safe operational error", async () => {
    const failing: RuntimeLogBucket = {
      put: async () => {
        throw new Error("secret-token@example.test");
      },
    };
    await expect(
      recordScheduledExecution({
        sink: createR2RuntimeLogSink(failing),
        execution: beginRuntimeExecution("scheduled"),
        threw: false,
      }),
    ).rejects.toThrow("runtime_log_write_failed");
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("r2_put_failed"));
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("secret-token");
  });
  it.each(["throw", "conflict"])("persistence %s preserves the original HTTP status and body", async (mode) => {
    const response = problem(403, { code: "forbidden" });
    const failing: RuntimeLogBucket = {
      put: async () => {
        if (mode === "throw") throw new Error("private-storage-secret");
        return null;
      },
    };
    await expect(
      recordHttpExecution({
        sink: createR2RuntimeLogSink(failing),
        execution: beginRuntimeExecution("http"),
        request: new Request("https://test/api/setup"),
        response,
      }),
    ).rejects.toThrow("runtime_log_write_failed");
    expect(response.status).toBe(403);
    expect(response.bodyUsed).toBe(false);
    expect(await response.json()).toEqual({ status: 403, code: "forbidden", instance, detail: "confidential-detail" });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(
      /private-storage-secret|confidential-detail/,
    );
  });
  it("records a safe fallback when an error body has already been consumed", async () => {
    const response = problem(500);
    await response.text();
    const { execution, text } = await http(response);
    expect(JSON.parse(text)).toMatchObject({ correlationId: execution.executionId, outcome: "server_error" });
  });
  it("enforces the final serialized byte limit before calling R2", async () => {
    const put = vi.fn<RuntimeLogBucket["put"]>();
    await expect(
      recordScheduledExecution({
        sink: createR2RuntimeLogSink({ put }),
        execution: { ...beginRuntimeExecution("scheduled"), startedAt: "x".repeat(5000) },
        threw: false,
      }),
    ).rejects.toThrow("runtime_log_write_failed");
    expect(put).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("payload_too_large"));
  });
});
