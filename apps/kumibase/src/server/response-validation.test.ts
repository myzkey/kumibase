import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import { problemMessagesEn } from "../api/problem-messages-en.ts";
import { makeProblem, problemHeadersFor } from "./problem.ts";
import { validateResponses } from "./response-validation.ts";
import type { RuntimeDiagnosticReporter } from "./runtime-diagnostic.ts";

const diagnostic = vi.fn<RuntimeDiagnosticReporter>();
afterEach(() => {
  vi.restoreAllMocks();
  diagnostic.mockReset();
});
describe("HTTP 応答のスキーマ検証", () => {
  it("契約にない値・追加の個人情報を送信せず、ログにも本文を残さない", async () => {
    const app = new Hono();
    app.use("*", validateResponses("https://kumibase.test", diagnostic));
    app.get("/api/health", (c) =>
      c.json({ ok: true, address: "秘密の住所" }, 200, {
        "content-length": "1",
        "content-encoding": "gzip",
        etag: "old",
      }),
    );
    const response = await app.request("/api/health");
    expect(response.status).toBe(500);
    expect(response.headers.has("content-length")).toBe(false);
    expect(response.headers.has("content-encoding")).toBe(false);
    expect(response.headers.has("etag")).toBe(false);
    expect(await response.json()).toMatchObject({ code: "internal_error" });
    expect(diagnostic).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ event: "response_contract_mismatch", level: "error" }),
    );
    expect(JSON.stringify(diagnostic.mock.calls)).not.toContain("秘密の住所");
  });
  it("正常な応答は保持し、仕様にない成功コードや JSON でない本文を拒否する", async () => {
    for (const body of [
      new Response('{"ok":true}', { status: 201 }),
      new Response("秘密の本文", { status: 200 }),
      Response.json({ ok: false }),
    ]) {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const app = new Hono();
      app.use("*", validateResponses("https://kumibase.test", diagnostic));
      app.get("/api/health", () => body);
      const response = await app.request("/api/health");
      expect(response.status).toBe(500);
      expect(await response.json()).toMatchObject({ code: "internal_error" });
    }
    const app = new Hono();
    app.use("*", validateResponses("https://kumibase.test", diagnostic));
    app.get("/api/health", (c) => c.json({ ok: true }));
    expect(await (await app.request("/api/health")).json()).toEqual({ ok: true });
  });
  it("仕様のドットを正規表現として扱わず、別のパスの404を変更しない", async () => {
    const app = new Hono();
    app.use("*", validateResponses("https://kumibase.test", diagnostic));
    expect((await app.request("/xwell-known/kumibase")).status).toBe(404);
  });
});

it("宣言にないエラーステータスや旧形式のエラーも本文を漏らさず Problem Details にする", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const response of [
    new Response("秘密の本文", { status: 502 }),
    Response.json({ code: "forbidden", secret: "秘密の本文" }, { status: 403 }),
    Response.json(
      {
        type: "https://kumibase.test/api/problems/forbidden",
        title: "禁止",
        detail: "禁止",
        instance: `urn:uuid:${crypto.randomUUID()}`,
        code: "forbidden",
        status: 401,
      },
      { status: 403, headers: { "content-type": "application/problem+json" } },
    ),
  ]) {
    const app = new Hono();
    app.use("*", validateResponses("https://kumibase.test", diagnostic));
    app.get("/api/health", () => response);
    const result = await app.request("/api/health");
    expect(result.status).toBe(500);
    expect(result.headers.get("content-type")).toContain("application/problem+json");
    expect(await result.json()).toMatchObject({ code: "internal_error", status: 500 });
  }
});

describe("runtime error locale validation", () => {
  const baseUrl = "https://kumibase.test";
  it.each(["ja", "en"] as const)(
    "preserves valid %s errors on routes without an OpenAPI contract",
    async (language) => {
      const body = makeProblem(baseUrl, 409, "period_already_closed", language);
      const app = new Hono();
      app.use("*", validateResponses(baseUrl, diagnostic));
      app.get("/api/extension", () => Response.json(body, { status: 409, headers: problemHeadersFor(language) }));
      const response = await app.request("/api/extension", { headers: { "accept-language": language } });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(body);
    },
  );
  it.each(["missing-language", "wrong-language", "missing-vary", "wrong-body", "raw-json"])(
    "detects and replaces %s without exposing the original response",
    async (failure) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const headers = new Headers(problemHeadersFor("en"));
      let body = makeProblem(baseUrl, 409, "period_already_closed", "en");
      if (failure === "missing-language") headers.delete("content-language");
      if (failure === "wrong-language") headers.set("content-language", "ja");
      if (failure === "missing-vary") headers.set("vary", "Origin");
      if (failure === "wrong-body") body = makeProblem(baseUrl, 409, "period_already_closed", "ja");
      if (failure === "raw-json") headers.set("content-type", "application/json");
      const app = new Hono();
      app.use("*", validateResponses(baseUrl, diagnostic));
      app.get("/api/extension", () => Response.json(body, { status: 409, headers }));
      const response = await app.request("/api/extension", { headers: { "accept-language": "en-US" } });
      expect(response.status).toBe(500);
      expect(response.headers.get("content-language")).toBe("en");
      expect(response.headers.get("vary")).toContain("Accept-Language");
      expect(await response.json()).toMatchObject({ code: "internal_error", detail: problemMessagesEn.internal_error });
      expect(diagnostic).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ event: "response_contract_mismatch", level: "error" }),
      );
    },
  );
});
