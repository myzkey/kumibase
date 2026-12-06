import { execFile } from "node:child_process";
import { mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { Client, type CallToolResult } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { revoke } from "./login.ts";
import { messages } from "./messages.ts";
import { writeSession, type Session } from "./session.ts";
import { makeHarness } from "./test-harness.ts";

const execute = promisify(execFile);
const entry = join(import.meta.dirname, "../dist/main.mjs");
const text = (result: CallToolResult) =>
  result.content
    .filter((item) => item.type === "text")
    .map((item) => item.text)
    .join("\n");

describe("MCP stdio against the real authenticated API", () => {
  let h: Awaited<ReturnType<typeof makeHarness>>, directory: string;
  const clients: Client[] = [];
  const connect = async (session: Session, modern = false, language = "en") => {
    const path = join(directory, `${crypto.randomUUID()}.mcp-session.json`);
    await writeSession(path, session);
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [entry, "serve", "--session-file", path],
      stderr: "pipe",
      env: { KUMIBASE_MCP_LANGUAGE: language },
    });
    let stderr = "";
    transport.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    const client = new Client(
      { name: "kumibase-integration-test", version: "0.0.1" },
      modern ? { versionNegotiation: { mode: { pin: "2026-07-28" } } } : {},
    );
    clients.push(client);
    await client.connect(transport);
    return { client, path, stderr: () => stderr };
  };
  beforeAll(async () => {
    await execute(process.execPath, [join(import.meta.dirname, "../scripts/build.mjs")]);
    directory = await mkdtemp(join(tmpdir(), "kumibase-mcp-wire-"));
    h = await makeHarness();
  }, 60_000);
  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await h?.close();
    if (directory) await rm(directory, { recursive: true, force: true });
  });
  it.each([false, true])(
    "advertises exactly eight read-only tools and interoperates with modern=%s",
    async (modern) => {
      const { client } = await connect(h.admin, modern);
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name).toSorted()).toEqual([
        "get_attendance_context",
        "get_daily_attendance",
        "get_flex_forecast",
        "get_identity",
        "get_monthly_attendance",
        "list_employees",
        "list_forecast_summaries",
        "simulate_flex_forecast",
      ]);
      for (const tool of tools)
        expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true });
      const identity = await client.callTool({ name: "get_identity", arguments: {} });
      expect(identity.isError).not.toBe(true);
      expect(identity.structuredContent).toMatchObject({
        data: { user: { email: "admin@example.test" }, membership: { tenantId: h.admin.tenantId } },
      });
      expect(text(identity)).not.toContain("session_token");
    },
  );
  it("reads context, daily, monthly, forecasts and sorted summaries without changing any business table", async () => {
    const { client, stderr } = await connect(h.admin);
    const before = await h.snapshot();
    const cursor = h.requests.length;
    const args = { employeeId: h.employeeId, workplaceId: h.workplaceId, month: "2026-04" };
    for (const [name, arguments_] of [
      ["list_employees", { limit: 1 }],
      ["get_attendance_context", { employeeId: h.employeeId }],
      ["get_daily_attendance", { employeeId: h.employeeId, workplaceId: h.workplaceId, date: "2026-04-01" }],
      ["get_monthly_attendance", args],
      ["get_flex_forecast", args],
      ["simulate_flex_forecast", { ...args, plans: [{ date: "2026-04-03", seconds: 43200 }] }],
      ["list_forecast_summaries", { month: "2026-04", sort: "employee_code" }],
    ] as const) {
      const result = await client.callTool({ name, arguments: arguments_ });
      expect(result.isError, `${name}: ${text(result)}`).not.toBe(true);
      expect(result.structuredContent).toHaveProperty("data");
    }
    expect(await h.snapshot()).toEqual(before);
    expect(h.requests.slice(cursor).filter((item) => item.method !== "GET")).toEqual([
      { method: "POST", path: `/api/attendance/employees/${h.employeeId}/flex-forecast` },
    ]);
    expect(stderr()).toBe("");
    const initial = await client.callTool({ name: "get_flex_forecast", arguments: args });
    const simulated = await client.callTool({
      name: "simulate_flex_forecast",
      arguments: { ...args, plans: [{ date: "2026-04-03", seconds: 43200 }] },
    });
    expect(simulated.structuredContent).not.toEqual(initial.structuredContent);
    expect((await client.callTool({ name: "get_flex_forecast", arguments: args })).structuredContent).toEqual(
      initial.structuredContent,
    );
  });
  it("uses the external API for non-persistent calculations with identical business results", async () => {
    const issued = await fetch(h.baseUrl + "/api/integrations/tokens", {
      method: "POST",
      headers: {
        cookie: h.admin.cookie,
        origin: h.baseUrl,
        "x-kumibase-tenant": h.admin.tenantId,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "External forecast test",
        scopes: ["attendance:read", "forecast:simulate"],
        expiresAt: Date.parse("2026-04-02T13:00:00+09:00") / 1000,
      }),
    });
    expect(issued.status).toBe(200);
    const raw: unknown = await issued.json();
    if (!raw || typeof raw !== "object" || !("secret" in raw) || typeof raw.secret !== "string")
      throw new Error("missing_external_test_token");
    const headers = { authorization: `Bearer ${raw.secret}`, "content-type": "application/json" };
    const before = await h.snapshot();
    const root = `${h.baseUrl}/api/external/v1/attendance/employees/${h.employeeId}`;
    for (const path of [
      "/context",
      `/monthly?workplaceId=${h.workplaceId}&month=2026-04`,
      `/daily?workplaceId=${h.workplaceId}&date=2026-04-01`,
      "/forecast-summary?month=2026-04",
    ]) {
      const response = await fetch(root + path, { headers });
      expect(response.status, path).toBe(200);
      await response.body?.cancel();
    }
    const url = root + `/flex-forecast?workplaceId=${h.workplaceId}&month=2026-04`;
    const initial = await fetch(url, { headers });
    expect(initial.status).toBe(200);
    const baseline: unknown = await initial.json();
    const simulated = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ plans: [{ date: "2026-04-03", seconds: 43200 }] }),
    });
    expect(simulated.status).toBe(200);
    expect(await simulated.json()).not.toEqual(baseline);
    const again = await fetch(url, { headers });
    expect(await again.json()).toEqual(baseline);
    expect(await h.snapshot()).toEqual(before);
  });
  it("limits members to themselves and permits HR to read company summaries", async () => {
    const { client } = await connect(h.member);
    const own = await client.callTool({ name: "list_employees", arguments: {} });
    expect(own.structuredContent).toMatchObject({ data: { total: 1, items: [{ id: h.employeeId }] } });
    expect(text(own)).not.toContain(h.otherId);
    const context = await client.callTool({ name: "get_attendance_context", arguments: { employeeId: h.otherId } });
    expect(context.isError).toBe(true);
    const overview = await client.callTool({ name: "list_forecast_summaries", arguments: { month: "2026-04" } });
    expect(overview.isError).toBe(true);
    expect(text(overview)).toContain('"code":"forbidden"');
    const { client: hr } = await connect(h.hr);
    expect((await hr.callTool({ name: "list_forecast_summaries", arguments: { month: "2026-04" } })).isError).not.toBe(
      true,
    );
  });
  it("validates identifiers, plan bounds and unknown mutations before API access", async () => {
    const { client } = await connect(h.admin);
    const count = h.requests.length;
    for (const [name, args] of [
      ["get_attendance_context", { employeeId: "../other" }],
      ["get_monthly_attendance", { employeeId: h.employeeId, workplaceId: h.workplaceId, month: "2026-13" }],
      [
        "simulate_flex_forecast",
        {
          employeeId: h.employeeId,
          workplaceId: h.workplaceId,
          month: "2026-04",
          plans: [{ date: "2026-04-03", seconds: -1 }],
        },
      ],
    ] as const) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, name).toBe(true);
    }
    await expect(client.callTool({ name: "create_punch", arguments: {} })).rejects.toThrow(
      "Tool create_punch not found",
    );
    expect(h.requests).toHaveLength(count);
  });
  it("reloads renewals but rejects switched identities and deleted credentials", async () => {
    const { client, path } = await connect(h.admin);
    const renewed = await h.signIn("admin@example.test");
    await writeSession(path, renewed);
    expect((await client.callTool({ name: "get_identity", arguments: {} })).isError).not.toBe(true);
    await writeSession(path, h.member);
    const changed = await client.callTool({ name: "get_identity", arguments: {} });
    expect(changed.isError).toBe(true);
    expect(text(changed)).toContain("identity_changed");
    await unlink(path);
    expect(text(await client.callTool({ name: "get_identity", arguments: {} }))).toContain("credential_missing");
  });
  it("honors server-side session revocation and local expiry", async () => {
    const session = await h.signIn("admin@example.test");
    const { client, path } = await connect(session);
    await revoke(session, "en");
    expect(text(await client.callTool({ name: "get_identity", arguments: {} }))).toContain("session_expired");
    await writeFile(path, JSON.stringify({ ...h.admin, expiresAt: 1 }));
    expect(text(await client.callTool({ name: "get_identity", arguments: {} }))).toContain("session_expired");
  });
  it("serves Japanese tool descriptions and localized errors", async () => {
    const { client } = await connect(h.member, false, "ja");
    expect((await client.listTools()).tools.find((tool) => tool.name === "simulate_flex_forecast")?.description).toBe(
      messages.ja.simulate_description,
    );
    const result = await client.callTool({ name: "list_forecast_summaries", arguments: { month: "2026-04" } });
    expect(text(result)).toContain("権限");
    expect(text(result)).not.toContain(h.member.cookie);
  });
  it("routes root login/logout commands to the application rather than registry authentication", async () => {
    for (const command of ["mcp:login", "mcp:logout"]) {
      const result = await execute("pnpm", [command, "--help"], { cwd: join(import.meta.dirname, "../../..") });
      expect(result.stdout + result.stderr).toContain("kumibase-mcp [serve|login|logout]");
      expect(result.stdout + result.stderr).not.toContain("npm registry");
    }
  });
  it("keeps stdout empty for CLI help and non-interactive login errors", async () => {
    const help = await execute(process.execPath, [entry, "--help"]);
    expect(help.stdout).toBe("");
    expect(help.stderr).toContain("kumibase-mcp");
    const result = await execute(process.execPath, [entry, "login", "--base-url", h.baseUrl]).catch(
      (error: unknown) => {
        if (!error || typeof error !== "object" || !("stdout" in error) || !("stderr" in error)) throw error;
        return error;
      },
    );
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("端末");
  });
});
