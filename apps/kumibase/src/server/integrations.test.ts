import { signWebhook } from "@kumibase/platform-application";
import { TenantId, UserId, RoleSet, Timestamp } from "@kumibase/platform-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { client, integrationHarnesses, PASSWORD, SETUP_TOKEN, BASE, type Harness } from "./testing/http.ts";

const NOW = Date.UTC(2026, 3, 1) / 1000;
const HOST = "hooks.example.test";
function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("invalid_test_array");
  return value;
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object") throw new Error("invalid_test_response");
  return value as Record<string, unknown>;
}
describe.each(integrationHarnesses)("external integration HTTP and durable webhooks (%s)", (_name, make) => {
  let h: Harness, admin: ReturnType<typeof client>, tenant: string, owner: string;
  let send: ReturnType<
    typeof vi.fn<(input: { url: string; body: string; headers: Record<string, string> }) => Promise<number>>
  >;
  const api = async (
    method: string,
    path: string,
    key?: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const response = await h.app.http.request(BASE + path, {
      method,
      headers: {
        ...(key ? { authorization: `Bearer ${key}` } : {}),
        ...headers,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json: unknown = await response.json();
    return { response, json };
  };
  const token = async (scopes = ["employees:read", "attendance:read", "forecast:simulate"]) => {
    const result = await admin.call("POST", "/api/integrations/tokens", {
      name: "Payroll connection",
      scopes,
      expiresAt: NOW + 3600,
    });
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    return { secret: String(result.json!.secret), record: record(result.json!.token) };
  };
  const webhook = async () => {
    const result = await admin.call("POST", "/api/integrations/webhooks", {
      name: "Changes",
      url: `https://${HOST}/receiver`,
      events: ["employee.register", "employee.rename"],
      enabled: true,
      expectedVersion: null,
    });
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    return { secret: String(result.json!.secret), record: record(result.json!.webhook) };
  };
  const employee = async (code = "E001") =>
    admin.call("POST", "/api/employees", { name: "Private employee name", employeeCode: code, hireDate: "2026-04-01" });
  const deliveries = async (id: string) =>
    (await admin.call("GET", `/api/integrations/webhooks/${id}/deliveries`)).json!;
  beforeEach(async () => {
    send = vi.fn<(input: { url: string; body: string; headers: Record<string, string> }) => Promise<number>>(
      async () => 204,
    );
    h = await make({
      webhookHosts: [HOST],
      webhookDispatchOnChange: false,
      webhookSender: { send: (input) => send(input) },
    });
    admin = client(h, "198.51.100.100");
    const setup = await admin.call("POST", "/api/setup", {
      setupToken: SETUP_TOKEN,
      tenantName: "Integration test",
      adminEmail: "admin@example.test",
    });
    const accepted = await admin.call("POST", "/api/invitations/accept", {
      token: setup.json!.invitationToken,
      name: "Admin",
      password: PASSWORD,
    });
    tenant = String(accepted.json!.tenantId);
    admin.setTenant(tenant);
    owner = String(record((await admin.call("GET", "/api/me")).json!.user).userId);
  }, 60_000);
  afterEach(async () => {
    await h?.settle();
    await h?.close();
  });
  it("issues scoped expiring tokens once, stores only hashes and returns no-store responses", async () => {
    const issued = await token();
    expect(issued.secret).toMatch(/^kb_/);
    const stored = await h.app.uow.begin().integrations.token(TenantId.of(tenant), String(issued.record.id));
    expect(stored?.tokenHash).toHaveLength(64);
    expect(stored?.tokenHash).not.toContain(issued.secret);
    const settings = await admin.call("GET", "/api/integrations");
    expect(settings.status).toBe(200);
    expect(JSON.stringify(settings.json)).not.toContain(issued.secret);
    expect(JSON.stringify(settings.json)).not.toContain("tokenHash");
    const result = await api("GET", "/api/external/v1/employees", issued.secret);
    expect(result.response.status).toBe(200);
    expect(result.response.headers.get("cache-control")).toBe("no-store");
  });
  it("paginates minimal employee data and keeps tokens outside the ordinary session API", async () => {
    await employee();
    await employee("E002");
    const issued = await token(["employees:read"]);
    const result = await api("GET", "/api/external/v1/employees?limit=1", issued.secret);
    expect(result.json).toMatchObject({ total: 2, nextOffset: 1 });
    expect(JSON.stringify(result.json)).not.toContain("hireDate");
    expect((await api("GET", "/api/employees", issued.secret)).response.status).toBe(401);
    expect(
      (
        await api("POST", "/api/employees", issued.secret, {
          name: "Injected",
          employeeCode: "X",
          hireDate: "2026-04-01",
        })
      ).response.status,
    ).toBe(401);
  });
  it("requires bearer credentials, rejects cookies and isolates company selection", async () => {
    const issued = await token();
    expect((await api("GET", "/api/external/v1/employees")).response.status).toBe(401);
    expect((await api("GET", "/api/external/v1/employees", "bad-token")).response.status).toBe(401);
    expect(
      (
        await api("GET", "/api/external/v1/employees", issued.secret, undefined, {
          "x-kumibase-tenant": crypto.randomUUID(),
        })
      ).response.status,
    ).toBe(403);
    expect(
      (
        await api("GET", "/api/external/v1/employees", issued.secret, undefined, {
          cookie: "kumibase.session_token=not-a-cookie",
        })
      ).response.status,
    ).toBe(403);
  });
  it("enforces each scope and leaves business data and revisions unchanged during external reads", async () => {
    const e = await employee();
    const id = String(e.json!.id);
    const issued = await token(["employees:read"]);
    const revision = await h.app.uow.begin().revision.read(TenantId.of(tenant));
    expect((await api("GET", "/api/external/v1/employees", issued.secret)).response.status).toBe(200);
    expect(
      (await api("GET", `/api/external/v1/attendance/employees/${id}/context`, issued.secret)).response.status,
    ).toBe(403);
    expect(
      (
        await api(
          "POST",
          `/api/external/v1/attendance/employees/${id}/flex-forecast?workplaceId=${crypto.randomUUID()}&month=2026-04`,
          issued.secret,
          { plans: [] },
        )
      ).response.status,
    ).toBe(403);
    expect(await h.app.uow.begin().revision.read(TenantId.of(tenant))).toBe(revision);
  });
  it("revokes tokens immediately and rejects expired keys", async () => {
    const issued = await token();
    expect((await admin.call("POST", `/api/integrations/tokens/${String(issued.record.id)}/revoke`)).status).toBe(200);
    expect((await api("GET", "/api/external/v1/employees", issued.secret)).response.status).toBe(401);
    const second = await token();
    h.setTime(NOW + 3601);
    expect((await api("GET", "/api/external/v1/employees", second.secret)).response.status).toBe(401);
  });
  it("checks the issuer's current membership and requires administrator access to management", async () => {
    const issued = await token();
    const tx = h.app.uow.begin();
    const membership = (await tx.memberships.listByUser(UserId.of(owner)))[0]!;
    membership.changeRoles(RoleSet.of(["hr"]), UserId.of(crypto.randomUUID()), Timestamp.of(NOW));
    tx.memberships.update(membership);
    await tx.commit();
    expect((await api("GET", "/api/external/v1/employees", issued.secret)).response.status).toBe(403);
    expect((await admin.call("GET", "/api/integrations")).status).toBe(403);
    expect(
      (
        await admin.call("POST", "/api/integrations/tokens", {
          name: "Bad",
          scopes: ["employees:read"],
          expiresAt: NOW + 3600,
        })
      ).status,
    ).toBe(403);
  });
  it("limits a token to sixty requests per minute and resets the window", async () => {
    const issued = await token();
    for (let n = 0; n < 60; n++)
      expect((await api("GET", "/api/external/v1/employees", issued.secret)).response.status).toBe(200);
    const limited = await api("GET", "/api/external/v1/employees", issued.secret, undefined, {
      "accept-language": "en",
    });
    expect(limited.response.status).toBe(429);
    expect(limited.json).toMatchObject({ code: "integration_rate_limited" });
    h.setTime(NOW + 61);
    expect((await api("GET", "/api/external/v1/employees", issued.secret)).response.status).toBe(200);
  }, 20_000);
  it("encrypts signing secrets and atomically queues only committed subscribed business changes", async () => {
    const hook = await webhook(),
      id = String(hook.record.id);
    const saved = await h.app.uow.begin().integrations.endpoint(TenantId.of(tenant), id);
    expect(saved?.secretCipher).not.toContain(hook.secret);
    expect(saved?.secretCipher).toMatch(/^v1\./);
    expect(JSON.stringify((await admin.call("GET", "/api/integrations")).json)).not.toContain(hook.secret);
    expect((await employee()).status).toBe(201);
    expect((await employee()).status).toBe(409);
    const rows = await deliveries(id);
    expect(rows.items).toHaveLength(1);
    expect(send).not.toHaveBeenCalled();
    await h.app.integrations.dispatch();
    expect(send).toHaveBeenCalledTimes(1);
    const sent = send.mock.calls[0]![0];
    expect(sent.url).toBe(`https://${HOST}/receiver`);
    expect(sent.headers["x-kumibase-signature"]).toBe(await signWebhook(hook.secret, NOW, sent.body));
    expect(JSON.parse(sent.body)).toMatchObject({ type: "employee.register", tenantId: tenant, apiVersion: "v1" });
    expect(sent.body).not.toContain("Private employee name");
    expect(sent.body).not.toContain("admin@example.test");
    expect(record(array((await deliveries(id)).items)[0])).toMatchObject({
      status: "succeeded",
      attempts: 1,
      lastStatus: 204,
    });
  });
  it("retries failures with stable event IDs and fresh signatures, preserving attempt history", async () => {
    const hook = await webhook(),
      id = String(hook.record.id);
    await employee();
    send.mockResolvedValueOnce(503);
    await h.app.integrations.dispatch();
    const first = send.mock.calls[0]![0];
    expect((await deliveries(id)).items).toMatchObject([{ status: "pending", attempts: 1, lastStatus: 503 }]);
    await h.app.integrations.dispatch();
    expect(send).toHaveBeenCalledTimes(1);
    h.setTime(NOW + 61);
    await h.app.integrations.dispatch();
    const second = send.mock.calls[1]![0];
    expect(second.body).toBe(first.body);
    expect(second.headers["x-kumibase-event-id"]).toBe(first.headers["x-kumibase-event-id"]);
    expect(second.headers["x-kumibase-signature"]).not.toBe(first.headers["x-kumibase-signature"]);
    const attempts = await admin.call(
      "GET",
      `/api/integrations/webhooks/${id}/deliveries/${second.headers["x-kumibase-event-id"]}/attempts`,
    );
    expect(attempts.status).toBe(200);
    expect(attempts.json).toMatchObject([
      { attempt: 1, httpStatus: 503, error: "http_error" },
      { attempt: 2, httpStatus: 204, error: null },
    ]);
  });
  it("stops automatic delivery after five failures and allows one explicit replay", async () => {
    const hook = await webhook(),
      id = String(hook.record.id);
    await employee();
    send.mockResolvedValue(503);
    for (let index = 0; index < 5; index++) {
      h.setTime(NOW + index * 1000);
      await h.app.integrations.dispatch();
    }
    expect(send).toHaveBeenCalledTimes(5);
    expect((await deliveries(id)).items).toMatchObject([{ status: "failed", attempts: 5 }]);
    h.setTime(NOW + 10000);
    await h.app.integrations.dispatch();
    expect(send).toHaveBeenCalledTimes(5);
    const eventId = String(record(array((await deliveries(id)).items)[0]).eventId);
    send.mockResolvedValue(204);
    expect((await admin.call("POST", `/api/integrations/webhooks/${id}/deliveries/${eventId}/retry`)).status).toBe(200);
    await h.app.integrations.dispatch();
    expect((await deliveries(id)).items).toMatchObject([{ status: "succeeded", attempts: 6 }]);
  });
  it("recovers an expired delivery lease without losing the prior attempt", async () => {
    const hook = await webhook(),
      id = String(hook.record.id);
    await employee();
    const tx = h.app.uow.begin(),
      t = TenantId.of(tenant),
      row = (await tx.integrations.due(t, NOW, 1))[0]!;
    tx.integrations.claim(t, row, crypto.randomUUID(), NOW);
    await tx.commit();
    await h.app.integrations.dispatch();
    expect(send).not.toHaveBeenCalled();
    h.setTime(NOW + 61);
    await h.app.integrations.dispatch();
    expect(send).toHaveBeenCalledOnce();
    const history = await admin.call("GET", `/api/integrations/webhooks/${id}/deliveries/${row.eventId}/attempts`);
    expect(history.json).toMatchObject([
      { attempt: 1, error: "delivery_interrupted" },
      { attempt: 2, httpStatus: 204, error: null },
    ]);
    expect((await admin.call("POST", `/api/integrations/webhooks/${id}/deliveries/${row.eventId}/retry`)).status).toBe(
      200,
    );
    for (let count = 2; count < 5; count++) {
      const clock = NOW + 1000 + (count - 2) * 61;
      h.setTime(clock);
      const interrupted = h.app.uow.begin(),
        pending = (await interrupted.integrations.due(t, clock, 1))[0]!;
      interrupted.integrations.claim(t, pending, crypto.randomUUID(), clock);
      await interrupted.commit();
    }
    h.setTime(NOW + 2000);
    await h.app.integrations.dispatch();
    expect(send).toHaveBeenCalledOnce();
    expect((await deliveries(id)).items).toMatchObject([
      { status: "failed", attempts: 5, lastError: "delivery_interrupted" },
    ]);
  });
  it("claims deliveries before network work so concurrent dispatchers do not send the same event", async () => {
    await webhook();
    await employee();
    await Promise.all([h.app.integrations.dispatch(), h.app.integrations.dispatch()]);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("cancels stale endpoint versions and permits explicit replay under the reviewed configuration", async () => {
    const hook = await webhook(),
      id = String(hook.record.id);
    await employee();
    const update = await admin.call("PUT", `/api/integrations/webhooks/${id}`, {
      name: "New receiver",
      url: `https://${HOST}/new`,
      events: ["employee.register"],
      enabled: true,
      expectedVersion: 1,
      rotateSecret: true,
    });
    expect(update.status).toBe(200);
    expect(update.json!.secret).not.toBe(hook.secret);
    await h.app.integrations.dispatch();
    expect(send).not.toHaveBeenCalled();
    const rows = await deliveries(id);
    expect(rows.items).toMatchObject([{ status: "cancelled", lastError: "endpoint_changed" }]);
    const eventId = record(array(rows.items)[0]).eventId;
    expect(
      (await admin.call("POST", `/api/integrations/webhooks/${id}/deliveries/${String(eventId)}/retry`)).status,
    ).toBe(200);
    await h.app.integrations.dispatch();
    expect(send.mock.calls[0]![0].url).toBe(`https://${HOST}/new`);
  });
  it("rejects unapproved URLs and optimistic update conflicts without changing settings", async () => {
    for (const url of [
      "http://127.0.0.1/a",
      "https://localhost/a",
      "https://evil.example/a",
      `https://${HOST}/a?secret=1`,
      `https://${HOST}:8443/a`,
    ]) {
      const result = await admin.call("POST", "/api/integrations/webhooks", {
        name: "Bad",
        url,
        events: ["punch.record"],
        enabled: true,
        expectedVersion: null,
      });
      expect(result.status).toBe(400);
    }
    const hook = await webhook();
    expect(
      (
        await admin.call("PUT", `/api/integrations/webhooks/${String(hook.record.id)}`, {
          name: "Stale",
          url: `https://${HOST}/a`,
          events: ["punch.record"],
          enabled: true,
          expectedVersion: 99,
        })
      ).status,
    ).toBe(409);
  });
});
