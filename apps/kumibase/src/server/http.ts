import { OpenAPIHono } from "@hono/zod-openapi";
import type { Attendance } from "@kumibase/attendance-application";
import type { KumibaseAuth } from "@kumibase/auth-better-auth";
import type { Integrations } from "@kumibase/platform-application";
import type { Organization } from "@kumibase/platform-application";
import type { Actor, Platform } from "@kumibase/platform-application";
import { DomainError, UnauthenticatedError } from "@kumibase/platform-domain";
import { bodyLimit } from "hono/body-limit";
import { html } from "hono/html";
import { HTTPException } from "hono/http-exception";

import { routes } from "../api/contracts.ts";
import { openapiConfig, registerSecurity } from "../api/openapi.ts";
import { requestLanguage } from "../i18n/locale.ts";
import { mountAttendanceRoutes } from "./attendance-http.ts";
import { mountIntegrationRoutes } from "./integration-http.ts";
import { mountOperationRoutes } from "./operations-http.ts";
import { problem, describeProblem, normalizeAuthError, type ProblemStatus } from "./problem.ts";
import { validateResponses } from "./response-validation.ts";
import type { RuntimeDiagnosticReporter } from "./runtime-diagnostic.ts";

/**
 * HTTP の API(プレゼンテーション層)。ユースケースを呼び、DTO を JSON で返す。
 * 認証は Better Auth(/api/auth/*)、業務の認可はユースケースの中で行う(ADR-0012)。
 */
export type HttpDeps = {
  platform: Platform;
  integrations: Integrations;
  webhookDispatchOnChange: boolean;
  organization: Organization;
  attendance: Attendance;
  ipAddressHeaders: string[];
  auth: KumibaseAuth;
  baseUrl: string;
  /** 応答の後に走らせる処理(監査ログの封印など)。Workers では waitUntil */
  background: (task: () => Promise<unknown>) => void;
  /** API の版(/.well-known/kumibase で返す) */
  version: string;
  diagnostic: RuntimeDiagnosticReporter;
  requestId?: () => string;
};

const STATUS_BY_ERROR: Record<string, ProblemStatus> = {
  ValidationError: 400,
  UnauthenticatedError: 401,
  ForbiddenError: 403,
  NotFoundError: 404,
  ConflictError: 409,
  IntegrationRateLimitError: 429,
};

export function createHttpApp(deps: HttpDeps) {
  const { platform, auth } = deps;
  const origin = new URL(deps.baseUrl).origin;
  const app = new OpenAPIHono({
    defaultHook: (result, c) => {
      if (!result.success) return problem(c, deps.baseUrl, 400, "invalid_request");
      return undefined;
    },
  });
  registerSecurity(app);
  app.use("*", validateResponses(deps.baseUrl, deps.diagnostic));

  app.onError(async (err, c) => {
    if (err instanceof DomainError) return problem(c, deps.baseUrl, STATUS_BY_ERROR[err.name] ?? 400, err.code);
    if (err instanceof HTTPException && err.status === 400) return problem(c, deps.baseUrl, 400, "invalid_json");
    const response = problem(c, deps.baseUrl, 500, "internal_error");
    const body: { instance: string } = await response.clone().json();
    deps.diagnostic({ event: "http_exception", level: "error", error: err, correlationId: body.instance });
    return response;
  });

  // 接続先の発見(ADR-0010)。共通のネイティブアプリが、どの版の API を話せばよいかを知る
  app.openapi(routes.discovery, (c) =>
    c.json(
      {
        product: "kumibase" as const,
        api: { versions: ["v1"] },
        version: deps.version,
        modules: ["platform", "attendance"],
        auth: { methods: ["password"] },
      },
      200,
    ),
  );

  app.openapi(routes.health, (c) => c.json({ ok: true as const }, 200));

  // 本文の大きさの上限。巨大な JSON を、値オブジェクトで検証する前の段階で止める
  app.use(
    "/api/*",
    bodyLimit({ maxSize: 64 * 1024, onError: (c) => problem(c, deps.baseUrl, 413, "payload_too_large") }),
  );
  app.on(["GET", "POST"], "/api/auth/*", async (c) =>
    normalizeAuthError(
      await auth.handler(c.req.raw),
      deps.baseUrl,
      requestLanguage(c.req.header("accept-language") ?? null),
    ),
  );

  // 自前のルートの CSRF 対策(PoC-0002)。Better Auth の照合は Better Auth のルートにしか効かず、
  // hono/csrf はフォーム系の Content-Type しか照合しないため、Content-Type に関係なく Origin を確かめる
  app.use("/api/*", async (c, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(c.req.method) || c.req.path.startsWith("/api/auth/")) return next();
    const requestOrigin = c.req.header("origin");
    const forbidden = requestOrigin !== undefined ? requestOrigin !== origin : Boolean(c.req.header("cookie"));
    if (forbidden) return problem(c, deps.baseUrl, 403, "forbidden_origin");
    return next();
  });

  const user = async (req: Request) => {
    const u = await auth.authenticate(req.headers);
    if (!u) throw new UnauthenticatedError("unauthenticated");
    return u;
  };
  /** ログイン中のユーザーと、X-Kumibase-Tenant で選んだテナントでの所属(1社1インスタンスでは省略できる) */
  const actor = async (req: Request): Promise<Actor> => {
    const resolved = await platform.resolveActor(await user(req), req.headers.get("x-kumibase-tenant") ?? undefined);
    const ip =
      deps.ipAddressHeaders
        .map((h) => req.headers.get(h))
        .find((v) => v !== null)
        ?.split(",")[0]
        ?.trim() ?? null;
    return { ...resolved, auditContext: { requestId: deps.requestId?.() ?? crypto.randomUUID(), ip } };
  };
  const sealLater = (tenantId: string) =>
    deps.background(async () => {
      const results = await Promise.allSettled([
        platform.audit.seal(tenantId),
        ...(deps.webhookDispatchOnChange ? [deps.integrations.dispatch(2, tenantId)] : []),
      ]);
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw new Error("background_maintenance_failed", { cause: failure.reason });
    });

  const publicPaths = new Set(["/api/setup", "/api/invitations/accept", "/api/health", "/api/openapi.json"]);
  app.use("/api/*", async (c, next) => {
    if (
      !publicPaths.has(c.req.path) &&
      !c.req.path.startsWith("/api/auth/") &&
      !c.req.path.startsWith("/api/external/v1/") &&
      !c.req.path.startsWith("/api/problems/")
    )
      await user(c.req.raw);
    await next();
  });
  app.doc31("/api/openapi.json", openapiConfig);
  mountIntegrationRoutes(app, {
    integrations: deps.integrations,
    platform,
    attendance: deps.attendance,
    actor,
    changed: sealLater,
  });
  mountOperationRoutes(app, { attendance: deps.attendance, platform, actor, sealLater });
  app.openapi(routes.problemType, (c) => {
    const language = requestLanguage(c.req.header("accept-language") ?? null);
    const definition = describeProblem(deps.baseUrl, c.req.valid("param").code, language);
    c.header("Content-Language", language);
    c.header("Vary", "Accept-Language", { append: true });
    if (c.req.header("accept")?.includes("text/html"))
      return c.html(
        html`<!doctype html>
          <html lang="${language}">
            <meta charset="utf-8" />
            <title>${definition.title}</title>
            <main>
              <h1>${definition.title}</h1>
              <p>${definition.detail}</p>
              <p>${language === "en" ? "Error code" : "エラーコード"}: <code>${definition.code}</code></p>
              <p>${language === "en" ? "Type URI" : "識別URI"}: <code>${definition.type}</code></p>
            </main>
          </html>`,
        200,
      );
    return c.json(definition, 200);
  });

  /* ---------- 初期登録(ADR-0008) ---------- */

  app.openapi(routes.setupRequired, async (c) => c.json({ required: await platform.setup.isRequired() }, 200));

  app.openapi(routes.bootstrap, async (c) => {
    const b = c.req.valid("json");
    const result = await platform.setup.bootstrap({
      setupToken: b.setupToken,
      tenantName: b.tenantName,
      adminEmail: b.adminEmail,
    });
    sealLater(result.tenantId);
    return c.json({ invitationToken: result.invitationToken }, 201);
  });

  /* ---------- 招待 ---------- */

  app.openapi(routes.acceptInvitation, async (c) => {
    const b = c.req.valid("json");
    const password = b.password;
    const accepted = await platform.invitations.acceptAsNewUser({
      token: b.token,
      name: b.name,
      password,
    });
    sealLater(accepted.tenantId);
    // 受諾の直後にログインした状態にする
    const headers = await auth.signInWithPassword({ email: accepted.email, password, headers: c.req.raw.headers });
    const res = c.json({ tenantId: accepted.tenantId }, 201);
    for (const cookie of headers.getSetCookie()) res.headers.append("set-cookie", cookie);
    return res;
  });

  app.openapi(routes.acceptExistingInvitation, async (c) => {
    const b = c.req.valid("json");
    const accepted = await platform.invitations.acceptAsExistingUser(await user(c.req.raw), b.token);
    sealLater(accepted.tenantId);
    return c.json(accepted, 200);
  });

  app.openapi(routes.invite, async (c) => {
    const a = await actor(c.req.raw);
    const b = c.req.valid("json");
    const employeeId = b.employeeId;
    const issued = await platform.invitations.issue(a, {
      email: b.email,
      kind: b.kind,
      roles: b.roles,
      ...(employeeId ? { employeeId } : {}),
    });
    sealLater(a.membership.tenantId.value);
    return c.json(issued, 201);
  });

  /* ---------- 自分 ---------- */

  app.openapi(routes.me, async (c) => {
    const u = await user(c.req.raw);
    return c.json({ user: u, memberships: await platform.membershipsOf(u) }, 200);
  });

  /* ---------- 従業員 ---------- */

  app.openapi(routes.employees, async (c) => c.json(await platform.employees.list(await actor(c.req.raw)), 200));

  app.openapi(routes.registerEmployee, async (c) => {
    const a = await actor(c.req.raw);
    const b = c.req.valid("json");
    const employee = await platform.employees.register(a, {
      employeeCode: b.employeeCode,
      name: b.name,
      nameKana: b.nameKana ?? null,
      hireDate: b.hireDate,
    });
    sealLater(a.membership.tenantId.value);
    return c.json(employee, 201);
  });

  app.openapi(routes.renameEmployee, async (c) => {
    const a = await actor(c.req.raw);
    const b = c.req.valid("json");
    const employee = await platform.employees.rename(a, {
      employeeId: c.req.valid("param").id,
      name: b.name,
      nameKana: b.nameKana ?? null,
      expectedVersion: b.expectedVersion,
    });
    sealLater(a.membership.tenantId.value);
    return c.json(employee, 200);
  });

  /* ---------- 監査ログ ---------- */

  app.openapi(routes.auditVerification, async (c) => {
    const a = await actor(c.req.raw);
    a.membership.authorize("audit.view");
    return c.json(await platform.audit.verify(a.membership.tenantId.value), 200);
  });

  mountAttendanceRoutes(app, {
    organization: deps.organization,
    attendance: deps.attendance,
    actor,
    sealLater,
    ipAddressHeaders: deps.ipAddressHeaders,
  });
  // API の未知のパスが Node の SPA フォールバックへ流れないようにする。
  app.all("/api/*", (c) => problem(c, deps.baseUrl, 404, "route_not_found"));
  app.notFound((c) => problem(c, deps.baseUrl, 404, "route_not_found"));
  return app;
}
