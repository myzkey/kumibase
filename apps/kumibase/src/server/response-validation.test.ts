import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

import { validateResponses } from "./response-validation.ts";

afterEach(() => vi.restoreAllMocks());
describe("HTTP 応答のスキーマ検証", () => {
  it("契約にない値・追加の個人情報を送信せず、ログにも本文を残さない", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {}),
      app = new Hono();
    app.use("*", validateResponses("https://kumibase.test"));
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
    expect(log).toHaveBeenCalledExactlyOnceWith("[kumibase] response contract mismatch: health");
  });
  it("正常な応答は保持し、仕様にない成功コードや JSON でない本文を拒否する", async () => {
    for (const body of [
      new Response('{"ok":true}', { status: 201 }),
      new Response("秘密の本文", { status: 200 }),
      Response.json({ ok: false }),
    ]) {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const app = new Hono();
      app.use("*", validateResponses("https://kumibase.test"));
      app.get("/api/health", () => body);
      const response = await app.request("/api/health");
      expect(response.status).toBe(500);
      expect(await response.json()).toMatchObject({ code: "internal_error" });
    }
    const app = new Hono();
    app.use("*", validateResponses("https://kumibase.test"));
    app.get("/api/health", (c) => c.json({ ok: true }));
    expect(await (await app.request("/api/health")).json()).toEqual({ ok: true });
  });
  it("仕様のドットを正規表現として扱わず、別のパスの404を変更しない", async () => {
    const app = new Hono();
    app.use("*", validateResponses("https://kumibase.test"));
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
    app.use("*", validateResponses("https://kumibase.test"));
    app.get("/api/health", () => response);
    const result = await app.request("/api/health");
    expect(result.status).toBe(500);
    expect(result.headers.get("content-type")).toContain("application/problem+json");
    expect(await result.json()).toMatchObject({ code: "internal_error", status: 500 });
  }
});
