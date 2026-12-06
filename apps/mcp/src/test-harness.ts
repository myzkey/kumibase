import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { serve } from "@hono/node-server";
import { openSqlite } from "@kumibase/db-sqlite/node";
import * as sqliteSchema from "@kumibase/db-sqlite/schema";
import { expect } from "vitest";

import { compose } from "../../kumibase/src/server/compose.ts";
import { login } from "./login.ts";
import type { Session } from "./session.ts";

export const PASSWORD = "public MCP integration password 123";
export async function makeHarness() {
  const directory = await mkdtemp(join(tmpdir(), "kumibase-mcp-api-"));
  const db = openSqlite(join(directory, "test.db"));
  db.migrate();
  const tasks: Promise<unknown>[] = [];
  let app: Awaited<ReturnType<typeof compose>> | undefined;
  const requests: { method: string; path: string }[] = [];
  const settle = async () => {
    while (tasks.length) await tasks.shift();
  };
  const http = serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      await settle();
      requests.push({ method: request.method, path: new URL(request.url).pathname });
      return app ? app.http.fetch(request) : new Response(null, { status: 503 });
    },
  });
  if (!http.listening) await once(http, "listening");
  const address = http.address();
  if (!address || typeof address === "string") throw new Error("unexpected_address");
  const baseUrl = `http://127.0.0.1:${address.port}`;
  app = await compose({
    executor: db.executor,
    auth: { db: db.db, provider: "sqlite", schema: sqliteSchema, transaction: false },
    tenancy: "single",
    baseUrl,
    clock: { now: () => Date.parse("2026-04-02T12:00:00+09:00") / 1000 },
    personnelKey: "A".repeat(43),
    secret: "mcp-test-secret-0123456789-0123456789",
    setupToken: "mcp-test-setup-0123456789",
    mail: { send: async () => undefined },
    ipAddressHeaders: [],
    background: (task) => void tasks.push(task()),
    version: "test",
  });
  const call = async (method: string, path: string, data?: unknown, session?: Session) => {
    const response = await fetch(baseUrl + path, {
      method,
      headers: {
        origin: baseUrl,
        "content-type": "application/json",
        ...(session ? { cookie: session.cookie, "x-kumibase-tenant": session.tenantId } : {}),
      },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
    const json: unknown = await response.json();
    expect(response.ok, JSON.stringify(json)).toBe(true);
    if (!json || typeof json !== "object") throw new Error("unexpected_response");
    return json as Record<string, unknown>;
  };
  const signIn = (email: string, tenantId?: string) =>
    login(
      { baseUrl, email, password: PASSWORD, tenantId },
      "en",
      async () => {
        throw new Error("unexpected_tenant_prompt");
      },
      async () => {
        throw new Error("unexpected_totp_prompt");
      },
    );
  const setup = await call("POST", "/api/setup", {
    setupToken: "mcp-test-setup-0123456789",
    tenantName: "MCP test",
    adminEmail: "admin@example.test",
  });
  await call("POST", "/api/invitations/accept", { token: setup.invitationToken, name: "Admin", password: PASSWORD });
  const admin = await signIn("admin@example.test");
  const employee = await call(
    "POST",
    "/api/employees",
    { employeeCode: "F001", name: "Flex employee", hireDate: "2026-04-01" },
    admin,
  );
  const other = await call(
    "POST",
    "/api/employees",
    { employeeCode: "F002", name: "Unconfigured employee", hireDate: "2026-04-01" },
    admin,
  );
  const workplace = await call(
    "POST",
    "/api/workplaces",
    { name: "Office", timeZone: "Asia/Tokyo", specialMeasure: false },
    admin,
  );
  const employeeId = String(employee.id),
    otherId = String(other.id),
    workplaceId = String(workplace.id);
  const system = await call(
    "POST",
    "/api/attendance/work-systems",
    {
      name: "Monthly flex",
      effectiveFrom: "2026-04-01",
      definition: {
        kind: "flex",
        schedule: null,
        flex: {
          settlementMonths: 1,
          frameBasis: "statutory",
          contractSeconds: 160 * 3600,
          standardDaySeconds: 8 * 3600,
          operationReview: {
            agreementReference: "Fictional agreement",
            rulesReference: "Fictional rules",
            autonomousStartEnd: true,
            noCarry: true,
          },
        },
      },
    },
    admin,
  );
  for (const [path, data] of [
    [
      `/api/workplaces/${workplaceId}/work-rule`,
      {
        effectiveFrom: "2026-04-01",
        weekStart: 1,
        closingDay: 0,
        autoDeductBreak: false,
        legalHoliday: { kind: "weekday", day: 0 },
        expectedVersion: null,
      },
    ],
    [
      `/api/workplaces/${workplaceId}/holiday-calendar`,
      { effectiveFrom: "2026-04-01", weekdays: [0, 6], includeNationalHolidays: false, expectedVersion: null },
    ],
    [
      `/api/employees/${employeeId}/employment`,
      {
        effectiveFrom: "2026-04-01",
        workplaceId,
        departmentId: null,
        jobTitle: null,
        employmentType: "regular",
        expectedVersion: null,
      },
    ],
    [
      `/api/employees/${employeeId}/attendance-assignment`,
      {
        effectiveFrom: "2026-04-01",
        workSystemId: system.id,
        weeklyWorkdays: 5,
        leaveGrantClass: "full",
        leaveGrantMethod: "hire_date",
        expectedVersion: null,
      },
    ],
  ] as const)
    await call("PUT", path, data, admin);
  await call(
    "POST",
    `/api/workplaces/${workplaceId}/supported-scope`,
    {
      conditions: {
        generalIndustry: true,
        ordinaryWorkers: true,
        noOtherEmployerHours: true,
        weeklyHoliday: true,
        hireDateLeave: true,
      },
      reference: "Fictional test scope",
      idempotencyKey: "mcp-scope",
    },
    admin,
  );
  const invite = async (email: string, roles: string[], link?: string) => {
    const invitation = await call(
      "POST",
      "/api/invitations",
      { email, kind: link ? "employee" : "external", roles, ...(link ? { employeeId: link } : {}) },
      admin,
    );
    const token = String(invitation.url).split("/invite/")[1];
    await call("POST", "/api/invitations/accept", { token, name: email, password: PASSWORD });
    return signIn(email, admin.tenantId);
  };
  const member = await invite("member@example.test", ["member"], employeeId);
  const hr = await invite("hr@example.test", ["hr"]);
  const snapshot = async () => {
    await settle();
    const tables = db.client
      .prepare<[], { name: string }>(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all();
    // Authentication may renew sessions or apply rate limits during GET requests. All business tables must be byte-identical.
    return tables
      .filter(({ name }) => !["session", "rate_limit"].includes(name))
      .map(({ name }) => ({
        name,
        rows: db.client
          .prepare(
            name === "integration_tokens"
              ? "SELECT tenant_id,id,owner_user_id,name,token_hash,scopes,created_at,expires_at,revoked_at FROM integration_tokens ORDER BY rowid"
              : `SELECT * FROM "${name.replaceAll('"', '""')}" ORDER BY rowid`,
          )
          .all(),
      }));
  };
  return {
    baseUrl,
    admin,
    member,
    hr,
    employeeId,
    otherId,
    workplaceId,
    requests,
    signIn,
    snapshot,
    async close() {
      await new Promise<void>((resolve, reject) => http.close((error) => (error ? reject(error) : resolve())));
      await settle();
      db.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}
