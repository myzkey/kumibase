import { mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it } from "vitest";

import type { RuntimeLogOutput } from "./console-runtime-log.ts";
import { createNodeLogSink } from "./node-log-sink.ts";
import type { NodeLogOptions } from "./node-log-store.ts";
import { createNodeRuntimeLog as injectedRuntime, safeNodeError } from "./node-runtime-log.ts";
const createNodeRuntimeLog = async (options: NodeLogOptions, output: RuntimeLogOutput) =>
  injectedRuntime(await createNodeLogSink(options, output));
const stdoutOnly = { maxBytes: 4096, maxFiles: 3, retentionDays: 30 };
const identity = "urn:uuid:11111111-1111-4111-8111-111111111111";
const errorResponse = () =>
  Response.json(
    { status: 500, code: "internal_error", instance: identity, detail: "private-response" },
    { status: 500, headers: { "content-type": "application/problem+json" } },
  );
it("writes bounded HTTP JSON, a server-generated response ID and a private file without request or response secrets", async () => {
  const directory = await mkdtemp(join(tmpdir(), "kumibase-runtime-"));
  const lines: string[] = [];
  const log = await createNodeRuntimeLog({ ...stdoutOnly, directory }, (line) => {
    lines.push(line);
  });
  try {
    const request = new Request("http://example.test/api/employees/private-person/personnel?token=query-secret", {
      headers: { authorization: "Bearer bearer-secret", cookie: "cookie-secret", "x-request-id": "attacker-forged-id" },
    });
    const response = await log.fetch(request, () => errorResponse());
    expect(await response.json()).toMatchObject({ detail: "private-response", instance: identity });
    const id = response.headers.get("x-request-id");
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(id).not.toBe("attacker-forged-id");
    await log.flush();
    const events = lines.map((line) => JSON.parse(line));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event: "http",
      executionId: id,
      correlationId: identity,
      status: 500,
      route: "personnel",
      level: "error",
    });
    const persisted = (
      await Promise.all((await readdir(directory)).map((name) => readFile(join(directory, name), "utf8")))
    ).join("");
    expect(persisted).toBe(lines.join("\n") + "\n");
    expect(persisted).not.toMatch(
      /private-person|private-response|bearer-secret|cookie-secret|query-secret|attacker-forged|example\.test/,
    );
    expect(Buffer.byteLength(lines[0]!)).toBeLessThanOrEqual(4096);
  } finally {
    await log.close();
    await rm(directory, { recursive: true, force: true });
  }
});
it("isolates concurrent request contexts and links background failures to their original request", async () => {
  const lines: string[] = [],
    log = await createNodeRuntimeLog(stdoutOnly, (line) => {
      lines.push(line);
    });
  const responses = await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      log.fetch(new Request("http://example.test/api/health"), async () => {
        await new Promise((resolve) => setTimeout(resolve, index % 3));
        log.background(async () => {
          throw new Error("SQL contains password=private-password");
        });
        return new Response("ok");
      }),
    ),
  );
  await log.flush();
  const events = lines.map((line) => JSON.parse(line)),
    http = events.filter((event) => event.event === "http"),
    tasks = events.filter((event) => event.event === "background");
  expect(new Set(http.map((event) => event.executionId)).size).toBe(20);
  expect(new Set(tasks.map((event) => event.parentExecutionId))).toEqual(
    new Set(responses.map((response) => response.headers.get("x-request-id"))),
  );
  expect(tasks).toHaveLength(20);
  expect(tasks.every((event) => event.outcome === "exception")).toBe(true);
  expect(lines.join("\n")).not.toMatch(/SQL contains|private-password/);
  await log.close();
});
it("turns outer failures into localized Problem Details and correlates diagnostics and completion", async () => {
  const lines: string[] = [],
    log = await createNodeRuntimeLog(stdoutOnly, (line) => {
      lines.push(line);
    });
  const result = await log.fetch(
    new Request("http://example.test/api/health", { headers: { "accept-language": "en" } }),
    () => {
      throw new TypeError("sensitive internal text");
    },
  );
  const body = await result.json();
  await log.flush();
  const events = lines.map((line) => JSON.parse(line)),
    diagnostic = events.find((event) => event.event === "http_exception"),
    completion = events.find((event) => event.event === "http");
  expect(result.status).toBe(500);
  expect(result.headers.get("content-language")).toBe("en");
  expect(diagnostic).toMatchObject({
    executionId: completion.executionId,
    correlationId: body.instance,
    errorKinds: ["TypeError"],
  });
  expect(completion).toMatchObject({ correlationId: body.instance, outcome: "exception" });
  expect(lines.join("\n")).not.toContain("sensitive internal text");
  await log.close();
});
it("classifies cause chains without logging messages, SQL, arbitrary error properties or absolute stack paths", () => {
  const cause = Object.assign(new Error("SELECT private-address FROM secret"), {
    code: "ENOSPC",
    stack: "Error: private\n    at save (/home/private-user/dist/node/server.mjs:12:4)",
  });
  const error = new Error("Bearer private-token", { cause });
  error.stack =
    "Error: hidden\n    at route (/home/private-user/src/server/http.ts:10:2)\n    at unknown (/secret/private-name.ts:9:3)";
  const safe = safeNodeError(error),
    encoded = JSON.stringify(safe);
  expect(safe).toMatchObject({
    errorKinds: ["Error", "Error"],
    errorCodes: ["ENOSPC"],
    errorFrames: ["http.ts:10:2", "server.mjs:12:4"],
  });
  expect(encoded).not.toMatch(/SELECT|private-|Bearer|home\/|secret\//);
  const second = new Error("another secret", { cause });
  second.stack = error.stack;
  expect(safeNodeError(second).errorFingerprint).toBe(safe.errorFingerprint);
  expect(safeNodeError("private non-error string").errorKinds).toEqual(["NonError"]);
});
it("bounds circular causes and survives throwing error getters", () => {
  const error = new Error("secret");
  error.cause = error;
  expect(safeNodeError(error).errorKinds).toHaveLength(1);
  Object.defineProperty(error, "stack", {
    get() {
      throw new Error("private getter");
    },
  });
  expect(() => safeNodeError(error)).not.toThrow();
});
it("records successful and failed scheduled work and flushes outstanding tasks", async () => {
  const lines: string[] = [],
    log = await createNodeRuntimeLog(stdoutOnly, (line) => {
      lines.push(line);
    });
  await log.scheduled(async () => undefined);
  await log.scheduled(async () => {
    throw new Error("private scheduled error");
  });
  await log.close();
  expect(
    lines
      .map((line) => JSON.parse(line))
      .filter((event) => event.event === "scheduled")
      .map((event) => event.outcome),
  ).toEqual(["ok", "exception"]);
  expect(lines.join("\n")).not.toContain("private scheduled error");
});
it("does not change business responses when the standard-output collector throws", async () => {
  const log = await createNodeRuntimeLog(stdoutOnly, () => {
    throw new Error("collector failed");
  });
  const response = await log.fetch(new Request("http://example.test/api/health"), () => new Response("ok"));
  expect(await response.text()).toBe("ok");
  await log.close();
});

it("reports file-write failures safely without rejecting successful application work", async () => {
  const parent = await mkdtemp(join(tmpdir(), "kumibase-log-failure-")),
    directory = join(parent, "runtime"),
    lines: string[] = [];
  const log = await createNodeRuntimeLog({ ...stdoutOnly, directory }, (line) => {
    lines.push(line);
  });
  try {
    await rename(directory, directory + "-old");
    await writeFile(directory, "not a directory");
    const result = await log.fetch(new Request("http://example.test/api/health"), () => new Response("business saved"));
    expect(result.status).toBe(200);
    expect(await result.text()).toBe("business saved");
    expect((await log.flush()).failedWrites).toBeGreaterThan(0);
    expect(lines.map((line) => JSON.parse(line))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: "runtime_log_write_failed",
          level: "error",
          errorCodes: ["ENOTDIR"],
          executionId: result.headers.get("x-request-id"),
        }),
      ]),
    );
    expect(lines.join("\n")).not.toContain(parent);
  } finally {
    await log.close();
    await rm(parent, { recursive: true, force: true });
  }
});
