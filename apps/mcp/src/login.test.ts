import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import type { Fetch } from "./api-client.ts";
import { login, logout } from "./login.ts";
import { McpFailure } from "./messages.ts";
import { writeSession } from "./session.ts";
import { exampleSession } from "./test-helpers.ts";

const session = exampleSession();
const membership = {
  tenantId: session.tenantId,
  tenantName: "Test company",
  kind: "employee",
  roles: ["admin"],
  employeeId: null,
};
const me = { user: { userId: session.userId, email: "admin@example.test" }, memberships: [membership] };
const input = { baseUrl: session.baseUrl, email: me.user.email, password: "public-test-password" };
const never = async (): Promise<never> => {
  throw new Error("unexpected_prompt");
};

describe("MCP login and logout", () => {
  it("keeps only the session cookie and selects a single company automatically", async () => {
    const fetch = vi.fn<Fetch>(async (url, init) => {
      if (url === session.baseUrl + "/api/auth/sign-in/email") {
        return Response.json({}, { headers: { "set-cookie": `${session.cookie}; Max-Age=3600; HttpOnly` } });
      }
      expect(url).toBe(session.baseUrl + "/api/me");
      expect(new Headers(init?.headers).get("cookie")).toBe(session.cookie);
      return Response.json(me);
    });
    const result = await login(input, "en", never, never, fetch);
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ email: input.email, password: input.password }));
    expect(result).toMatchObject({ cookie: session.cookie, userId: session.userId, tenantId: session.tenantId });
    expect(result.expiresAt).toBeLessThanOrEqual(Date.now() + 3600_000);
    expect(JSON.stringify(result)).not.toContain(input.password);
  });
  it("completes a TOTP challenge without persisting the two-factor cookie or code", async () => {
    const readCode = vi.fn<() => Promise<string>>(async () => "123456");
    const fetch = vi.fn<Fetch>(async (url) => {
      if (url === session.baseUrl + "/api/auth/sign-in/email")
        return Response.json(
          { twoFactorRedirect: true },
          { headers: { "set-cookie": "kumibase.two_factor=public-challenge; HttpOnly" } },
        );
      if (url === session.baseUrl + "/api/auth/two-factor/verify-totp") {
        return Response.json({}, { headers: { "set-cookie": `${session.cookie}; HttpOnly` } });
      }
      return Response.json(me);
    });
    const result = await login(input, "ja", never, readCode, fetch);
    expect(readCode).toHaveBeenCalledOnce();
    expect(new Headers(fetch.mock.calls[1]?.[1]?.headers).get("cookie")).toBe("kumibase.two_factor=public-challenge");
    expect(fetch.mock.calls[1]?.[1]?.body).toBe(JSON.stringify({ code: "123456", trustDevice: false }));
    expect(result.cookie).toBe(session.cookie);
    expect(JSON.stringify(result)).not.toContain("two_factor");
    expect(JSON.stringify(result)).not.toContain("123456");
  });
  it("requires an explicit choice when several companies are available", async () => {
    const second = { ...membership, tenantId: "33333333-3333-4333-8333-333333333333" };
    const fetch: Fetch = async (url) =>
      url === session.baseUrl + "/api/me"
        ? Response.json({ ...me, memberships: [membership, second] })
        : Response.json({}, { headers: { "set-cookie": session.cookie } });
    const select = vi.fn<() => Promise<string>>(async () => second.tenantId);
    expect((await login(input, "en", select, never, fetch)).tenantId).toBe(second.tenantId);
    expect(select).toHaveBeenCalledOnce();
    await expect(login({ ...input, tenantId: crypto.randomUUID() }, "en", never, never, fetch)).rejects.toThrow(
      "tenant_required",
    );
  });
  it("rejects wrong credentials, unsupported challenges, malformed OTP and missing session cookies", async () => {
    await expect(
      login(input, "en", never, never, async () => Response.json({ message: "private" }, { status: 401 })),
    ).rejects.toThrow("auth_failed");
    await expect(login(input, "en", never, never, async () => Response.json({ challenge: "private" }))).rejects.toThrow(
      "auth_challenge",
    );
    await expect(
      login(
        input,
        "en",
        never,
        async () => "bad",
        async () => Response.json({ twoFactorRedirect: true }),
      ),
    ).rejects.toThrow("auth_failed");
    await expect(
      login(
        input,
        "en",
        never,
        async () => "123456",
        async () => Response.json({ twoFactorRedirect: true }),
      ),
    ).rejects.toThrow("auth_failed");
  });
  it("revokes even a locally expired session and removes its private file", async () => {
    const directory = await mkdtemp(join(tmpdir(), "mcp-logout-"));
    const path = join(directory, "session.mcp-session.json");
    try {
      await writeSession(path, session);
      await writeFile(path, JSON.stringify({ ...session, expiresAt: 1 }));
      const fetch = vi.fn<Fetch>(async (_url, init) => {
        expect(init?.method).toBe("POST");
        expect(new Headers(init?.headers).get("cookie")).toBe(session.cookie);
        return Response.json({ success: true });
      });
      await logout(path, "en", fetch);
      expect(fetch).toHaveBeenCalledOnce();
      await expect(readFile(path)).rejects.toThrow("ENOENT");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it("reports failed remote revocation while still removing local credentials", async () => {
    const directory = await mkdtemp(join(tmpdir(), "mcp-logout-"));
    const path = join(directory, "session.mcp-session.json");
    try {
      await writeSession(path, session);
      await expect(
        logout(path, "en", async () => {
          throw new McpFailure("request_failed");
        }),
      ).rejects.toThrow("logout_failed");
      await expect(readFile(path)).rejects.toThrow("ENOENT");
      await logout(path, "en", async () => {
        throw new Error("must_not_connect");
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
