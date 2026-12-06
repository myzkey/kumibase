import { afterEach, describe, expect, it, vi } from "vitest";

import { KumibaseApi, readJson, type Fetch } from "./api-client.ts";
import { errorMessage } from "./messages.ts";
import { exampleSession } from "./test-helpers.ts";

const session = exampleSession();
const me = {
  user: { userId: session.userId, email: "member@example.test" },
  memberships: [
    {
      tenantId: session.tenantId,
      tenantName: "テスト会社",
      kind: "employee",
      roles: ["member"],
      employeeId: "44444444-4444-4444-8444-444444444444",
    },
  ],
};
afterEach(() => vi.useRealTimers());
describe("MCP HTTP API boundary", () => {
  it("pins tenant, credentials and origin while filtering other memberships", async () => {
    const fetch = vi.fn<Fetch>(async (_url, init) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("cookie")).toBe(session.cookie);
      expect(headers.get("x-kumibase-tenant")).toBe(session.tenantId);
      expect(headers.get("origin")).toBe(session.baseUrl);
      expect(headers.get("accept-language")).toBe("en");
      expect(init?.redirect).toBe("manual");
      return Response.json({
        ...me,
        memberships: [...me.memberships, { ...me.memberships[0], tenantId: "55555555-5555-4555-8555-555555555555" }],
      });
    });
    const identity = await new KumibaseApi(session, "en", fetch).identity();
    expect(identity.membership.tenantId).toBe(session.tenantId);
    expect(JSON.stringify(identity)).not.toContain("55555555");
    expect(JSON.stringify(identity)).not.toContain("session_token");
  });
  it("rejects redirects without following them with credentials", async () => {
    const fetch = vi.fn<Fetch>(
      async () => new Response(null, { status: 302, headers: { location: "https://evil.test/?secret=private" } }),
    );
    await expect(new KumibaseApi(session, "ja", fetch).identity()).rejects.toThrow("redirect_denied");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("detects changed users and revoked memberships", async () => {
    for (const response of [
      { ...me, user: { ...me.user, userId: "55555555-5555-4555-8555-555555555555" } },
      { ...me, memberships: [] },
    ]) {
      await expect(new KumibaseApi(session, "ja", async () => Response.json(response)).identity()).rejects.toThrow(
        "identity_changed",
      );
    }
  });
  it("uses only POST simulation, with an exact plan body", async () => {
    const fetch = vi.fn<Fetch>(async (url, init) => {
      expect(typeof url === "string" ? url : url instanceof URL ? url.href : url.url).toContain(
        "/flex-forecast?workplaceId=",
      );
      expect(init?.method).toBe("POST");
      if (typeof init?.body !== "string") throw new Error("missing_body");
      expect(JSON.parse(init.body)).toEqual({ plans: [{ date: "2026-04-03", seconds: 28800 }] });
      return Response.json({ bad: "response" });
    });
    await expect(
      new KumibaseApi(session, "ja", fetch).forecast("employee", "workplace", "2026-04", undefined, [
        { date: "2026-04-03", seconds: 28800 },
      ]),
    ).rejects.toThrow("invalid_response");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("redacts upstream error text and maps public error codes", async () => {
    const error = {
      type: "https://example.test/api/problems/forbidden",
      title: "private",
      detail: "cookie=private",
      status: 403,
      instance: "https://example.test/api/employees",
      code: "forbidden",
    };
    const caught: unknown = await new KumibaseApi(session, "en", async () => Response.json(error, { status: 403 }))
      .employees()
      .catch((value: unknown) => value);
    expect(errorMessage(caught, "en").code).toBe("forbidden");
    expect(JSON.stringify(errorMessage(caught, "en"))).not.toContain("private");
  });
  it("rejects malformed JSON and oversized streamed results", async () => {
    await expect(readJson(new Response("not JSON"))).rejects.toThrow("invalid_response");
    await expect(readJson(new Response(new Uint8Array(2 * 1024 * 1024 + 1)))).rejects.toThrow("response_too_large");
  });
  it.each([401, 403])("preserves authorization failures even for non-JSON responses %s", async (status) => {
    const fetch: Fetch = async () => new Response("private proxy error", { status });
    await expect(new KumibaseApi(session, "en", fetch).employees()).rejects.toThrow(
      status === 401 ? "session_expired" : "forbidden",
    );
  });
  it("cancels oversized bodies before reading them", async () => {
    let cancelled = false;
    const response = new Response(
      new ReadableStream({
        cancel() {
          cancelled = true;
        },
      }),
      { headers: { "content-length": String(3 * 1024 * 1024) } },
    );
    await expect(readJson(response)).rejects.toThrow("response_too_large");
    expect(cancelled).toBe(true);
  });
  it("localizes body-read cancellation and deadline errors", async () => {
    const aborted = new AbortController();
    aborted.abort();
    const broken = () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new DOMException("private URL", "AbortError"));
          },
        }),
      );
    await expect(readJson(broken(), aborted.signal)).rejects.toThrow("cancelled");
    await expect(readJson(broken())).rejects.toThrow("timed_out");
  });
  it("propagates caller cancellation without leaking network errors", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetch: Fetch = async () => {
      throw new Error("private-network-url");
    };
    await expect(new KumibaseApi(session, "ja", fetch).employees(controller.signal)).rejects.toThrow("cancelled");
  });
});
