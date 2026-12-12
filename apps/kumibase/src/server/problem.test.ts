import { ForbiddenError } from "@kumibase/platform-domain";
import { describe, expect, it, vi, afterEach } from "vitest";

import { error as problemSchema } from "../api/schemas.ts";
import { createConsoleDiagnosticReporter } from "./console-runtime-log.ts";
import { createHttpApp, type HttpDeps } from "./http.ts";
import { makeProblem, normalizeAuthError } from "./problem.ts";

const BASE = "https://kumibase.test";
afterEach(() => vi.restoreAllMocks());
const app = (platform: unknown = {}, auth: unknown = { authenticate: async () => null }) =>
  createHttpApp({
    baseUrl: BASE,
    platform,
    auth,
    diagnostic: createConsoleDiagnosticReporter(),
  } as unknown as HttpDeps);
async function inspect(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("content-type")).toMatch(/^application\/problem\+json/);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = problemSchema.parse(await response.json());
  expect(body).toMatchObject({
    status,
    code,
    type: `${BASE}/api/problems/${code}`,
    instance: expect.stringMatching(/^urn:uuid:/),
    title: expect.any(String),
    detail: expect.any(String),
  });
  return body;
}
describe("RFC 9457 のエラーレスポンス", () => {
  it("入力不正・壊れた JSON・本文サイズ・未認証・Origin を同じメディアタイプで返す", async () => {
    expect.hasAssertions();
    const server = app();
    const request = (path: string, body: string, headers: Record<string, string> = {}) =>
      server.request(BASE + path, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body,
      });
    await inspect(await request("/api/setup", "{}"), 400, "invalid_request");
    await inspect(await request("/api/setup", "{broken"), 400, "invalid_json");
    await inspect(await request("/api/setup", JSON.stringify({ data: "x".repeat(65536) })), 413, "payload_too_large");
    await inspect(await request("/api/employees", "{}"), 401, "unauthenticated");
    await inspect(await request("/api/setup", "{}", { origin: "https://evil.example" }), 403, "forbidden_origin");
  });
  it("例外の message・details・クエリや Host を本文や識別 URI に使わない", async () => {
    const platform = {
      setup: {
        isRequired: async () => {
          throw new ForbiddenError("forbidden", "秘密の住所 SQL password", { secret: "秘密の住所" });
        },
      },
    };
    const domain = await inspect(
      await app(platform).request(`${BASE}/api/setup?password=secret`, { headers: { host: "evil.example" } }),
      403,
      "forbidden",
    );
    expect(JSON.stringify(domain)).not.toMatch(/秘密|SQL|password|evil/);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const unexpected = {
      setup: {
        isRequired: async () => {
          throw new Error("秘密の住所 SQL password");
        },
      },
    };
    const body = await inspect(await app(unexpected).request(`${BASE}/api/setup?token=secret`), 500, "internal_error");
    expect(JSON.stringify(body)).not.toMatch(/秘密|SQL|password|token|secret/);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/秘密|SQL|password/);
  });
  it("発生ごとに instance が異なり、同じ問題の type・title は固定する", () => {
    const first = makeProblem(BASE, 409, "stale_version", "ja"),
      second = makeProblem(BASE, 409, "stale_version", "ja");
    expect(first.instance).not.toBe(second.instance);
    expect(first.type).toBe(second.type);
    expect(first.title).toBe(second.title);
    expect(makeProblem("https://user:secret@kumibase.test/base?token=secret", 409, "stale_version", "ja").type).toBe(
      `${BASE}/api/problems/stale_version`,
    );
  });
  it("type URI をログインなしで参照でき、JSON と HTML の説明が実際の応答と一致する", async () => {
    const server = app(),
      definition = makeProblem(BASE, 409, "stale_version", "ja"),
      response = await server.request(definition.type);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      type: definition.type,
      title: definition.title,
      detail: definition.detail,
      code: definition.code,
    });
    const html = await server.request(definition.type, { headers: { accept: "text/html" } });
    expect(html.status).toBe(200);
    expect(html.headers.get("content-type")).toContain("text/html");
    expect(await html.text()).toContain(definition.title);
    const unknown = await server.request(`${BASE}/api/problems/constructor`);
    expect(unknown.status).toBe(200);
    expect(await unknown.json()).toMatchObject({
      code: "constructor",
      title: expect.any(String),
      detail: expect.any(String),
    });
  });
  it("未知の API が SPA の HTML に流れず、Problem Details を返す", async () => {
    expect.hasAssertions();
    const server = app({}, { authenticate: async () => ({ userId: crypto.randomUUID(), email: "user@example.test" }) });
    await inspect(await server.request(`${BASE}/api/not-existing?token=secret`), 404, "route_not_found");
  });
  it("認証の 429 と 5xx を統一し、Retry-After・Cookie を保ち、古い本文ヘッダは除く", async () => {
    const response = Response.json(
      { code: "secret_code", message: "SQL 秘密" },
      {
        status: 429,
        headers: {
          "retry-after": "60",
          "set-cookie": "session=; Max-Age=0",
          "content-length": "123",
          "content-encoding": "gzip",
          etag: "old",
        },
      },
    );
    const normalized = await normalizeAuthError(response, BASE, "ja");
    await inspect(normalized, 429, "rate_limited");
    expect(normalized.headers.get("retry-after")).toBe("60");
    expect(normalized.headers.getSetCookie()).toEqual(["session=; Max-Age=0"]);
    for (const header of ["content-length", "content-encoding", "etag"])
      expect(normalized.headers.has(header)).toBe(false);
    await inspect(
      await normalizeAuthError(
        Response.json({ code: "INVALID_EMAIL_OR_PASSWORD", message: "秘密" }, { status: 503 }),
        BASE,
        "ja",
      ),
      503,
      "internal_error",
    );
    const success = Response.json({ success: true }, { headers: { "set-cookie": "session=new" } });
    expect(await normalizeAuthError(success, BASE, "ja")).toBe(success);
  });
  it("Better Auth のエラーも HTTP 境界で変換する", async () => {
    const auth = {
      handler: async () =>
        Response.json({ code: "INVALID_EMAIL_OR_PASSWORD", message: "秘密のプロバイダエラー" }, { status: 401 }),
    };
    const response = await app({}, auth).request(`${BASE}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    const body = await inspect(response, 401, "INVALID_EMAIL_OR_PASSWORD");
    expect(body.detail).toBe("メールアドレスかパスワードが違います。");
  });
});
