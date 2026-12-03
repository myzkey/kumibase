import { OpenAPIHono } from "@hono/zod-openapi";

import { routes } from "./contracts.ts";

export const openapiConfig = {
  openapi: "3.1.0",
  info: {
    title: "kumibase API",
    version: "0.0.1",
    description:
      "独自の業務 API。認証は Better Auth の /api/auth/* が管理する。セッション Cookie と、複数所属時の X-Kumibase-Tenant を使用する。変更リクエストには公開 URL の Origin を送る。本文上限64 KiB。業務ルール・認可はユースケースで検証する。",
  },
};
export function registerSecurity(app: OpenAPIHono): void {
  app.openAPIRegistry.registerComponent("securitySchemes", "session", {
    type: "apiKey",
    in: "cookie",
    name: "kumibase.session_token",
    description: "Better Auth のセッション。HTTPS では __Secure- 接頭辞を使用",
  });
  app.openAPIRegistry.registerComponent("securitySchemes", "secureSession", {
    type: "apiKey",
    in: "cookie",
    name: "__Secure-kumibase.session_token",
    description: "HTTPS での Better Auth セッション",
  });
}
/** DB や秘密情報なしで、実際の HTTP 登録と同じルート定義から生成する。 */
export function openapiDocument() {
  const app = new OpenAPIHono();
  registerSecurity(app);
  for (const route of Object.values(routes)) app.openAPIRegistry.registerPath(route);
  return app.getOpenAPI31Document(openapiConfig);
}
