import { describe, expect, it } from "vitest";

import { createHttpApp, type HttpDeps } from "../server/http.ts";
import { routes } from "./contracts.ts";
import { openapiDocument } from "./openapi.ts";
import { operationRoutes } from "./operation-contracts.ts";

// ルート台帳・公開仕様・入力の拒否だけを検証する。業務ハンドラを実行するテストは HTTP 結合テストに置く。
const app = () =>
  createHttpApp({ baseUrl: "https://kumibase.test", auth: { authenticate: async () => null } } as unknown as HttpDeps);
describe("Zod と実際の HTTP 登録から生成する OpenAPI", () => {
  it.each(Object.values(operationRoutes))("追加業務APIも入力検証前に認証を要求する: $operationId", async (route) => {
    const url = route.path.replaceAll(/\{[^}]+\}/g, "00000000-0000-4000-8000-000000000001");
    const response = await app().request(`https://kumibase.test${url}`, {
      method: route.method.toUpperCase(),
      ...(route.method === "get" ? {} : { headers: { "content-type": "application/json" }, body: "{}" }),
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "unauthenticated" });
    expect(route.security).toEqual([{ session: [] }, { secureSession: [] }]);
  });
  it("全ての独自エンドポイントが仕様と一致し、認証・仕様自身の入口は明示的に分ける", () => {
    const actual = new Set(
      app()
        .routes.filter((r) => r.method !== "ALL" && !r.path.startsWith("/api/auth/") && r.path !== "/api/openapi.json")
        .map((r) => `${r.method} ${r.path.replaceAll(/:([^/]+)/g, "{$1}")}`),
    );
    const declared = new Set(Object.values(routes).map((r) => `${r.method.toUpperCase()} ${r.path}`));
    expect(actual).toEqual(declared);
    const doc = openapiDocument();
    expect(doc.openapi).toBe("3.1.0");
    expect(
      Object.values(doc.paths ?? {}).flatMap((path) =>
        Object.values(path ?? {}).filter(
          (value) => typeof value === "object" && value !== null && "operationId" in value,
        ),
      ),
    ).toHaveLength(declared.size);
    expect(doc.components?.securitySchemes).toMatchObject({
      session: { in: "cookie", name: "kumibase.session_token" },
      secureSession: { in: "cookie", name: "__Secure-kumibase.session_token" },
    });
    expect(doc.paths?.["/api/attendance/punches"]?.post).toMatchObject({
      operationId: "punch",
      requestBody: { required: true },
      parameters: expect.arrayContaining([
        expect.objectContaining({ name: "idempotency-key", in: "header", required: true }),
      ]),
    });
  });
  it("Problem Details の生成スキーマが全標準フィールドを許可し、allOf の閉じた型同士で衝突しない", () => {
    const document = openapiDocument(),
      schema = document.components?.schemas?.ProblemDetails;
    expect(schema).toMatchObject({
      type: "object",
      additionalProperties: false,
      required: expect.arrayContaining(["type", "title", "status", "detail", "instance", "code"]),
      properties: {
        type: expect.any(Object),
        title: expect.any(Object),
        status: expect.any(Object),
        detail: expect.any(Object),
        instance: expect.any(Object),
        code: expect.any(Object),
      },
    });
    expect(document.paths?.["/api/employees"]?.get?.responses?.["401"]).toMatchObject({
      content: { "application/problem+json": { schema: { $ref: "#/components/schemas/ProblemDetails" } } },
    });
  });
  it("DB・ログインなしで公開する仕様が、保存用の生成元と一致する", async () => {
    const response = await app().request("https://kumibase.test/api/openapi.json");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(JSON.parse(JSON.stringify(openapiDocument())));
  });
  it.each(["null", "[]", '{"tenantName":123}', "{broken"])(
    "不正な JSON・入力を業務処理の前に拒否する: %s",
    async (body) => {
      const response = await app().request("https://kumibase.test/api/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: body === "{broken" ? "invalid_json" : "invalid_request" });
    },
  );
  it("認証・Origin・本文サイズの制約をスキーマ検証より前に適用する", async () => {
    const server = app();
    const unauthenticated = await server.request("https://kumibase.test/api/employees", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(unauthenticated.status).toBe(401);
    expect(await unauthenticated.json()).toMatchObject({ code: "unauthenticated" });
    const csrf = await server.request("https://kumibase.test/api/setup", {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: "{}",
    });
    expect(csrf.status).toBe(403);
    expect(await csrf.json()).toMatchObject({ code: "forbidden_origin" });
    const oversized = await server.request("https://kumibase.test/api/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data: "a".repeat(65536) }),
    });
    expect(oversized.status).toBe(413);
    expect(await oversized.json()).toMatchObject({ code: "payload_too_large" });
  });
});
