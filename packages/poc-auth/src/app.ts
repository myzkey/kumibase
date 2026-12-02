import { Hono } from "hono";
import { createMiddleware } from "hono/factory";

import type { KumibaseAuth } from "./auth.ts";
import type { Membership, PlatformStore } from "./ports.ts";

/**
 * PoC の HTTP API。
 * - /api/auth/*            Better Auth(認証)
 * - /api/invitations/*     招待の受諾(共通基盤)
 * - /api/me/tenants        自分の所属
 * - /api/employees         業務データの例。認証(誰か)と認可(どのテナントの何ができるか)を分けて判定する
 *
 * 選択中のテナントはセッションに持たず、リクエストごとに X-Kumibase-Tenant で指定させ、毎回所属を確かめる。
 */
type Env = { Variables: { userId: string; userEmail: string; membership: Membership } };

export async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function createApp(
  auth: KumibaseAuth,
  store: PlatformStore,
  opts: { baseURL: string; now?: () => number; singleTenantId?: string },
) {
  const now = opts.now ?? (() => Date.now());
  const app = new Hono<Env>();

  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

  // Better Auth の Origin の照合は Better Auth のルートにしか効かない。自前のルートはここで照合する。
  // hono/csrf はフォーム系の Content-Type しか照合しないため使わない(PoC-0002 で JSON が素通りすることを確認)
  app.use("/api/*", async (c, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(c.req.method) || c.req.path.startsWith("/api/auth/")) return next();
    const origin = c.req.header("origin");
    const hasCookie = Boolean(c.req.header("cookie"));
    // Origin があれば自サイトに限る。Origin が無いのに Cookie を持つ状態変更のリクエストも拒否する
    // (Cookie を持たないブラウザ以外のクライアントは、CSRF の対象にならないので通す)
    if (origin !== undefined ? origin !== new URL(opts.baseURL).origin : hasCookie)
      return c.json({ code: "forbidden_origin" }, 403);
    await next();
  });

  /** 認証: セッションからユーザーを決める(Better Auth の型はここから外に出さない) */
  const authenticate = async (headers: Headers) => {
    const session = await auth.api.getSession({ headers });
    return session ? { userId: session.user.id, email: session.user.email } : null;
  };

  /** 認可の入口: テナントの所属を確かめる。ロールに基づく判定は業務側(permission × scope)で行う */
  const requireTenant = createMiddleware<Env>(async (c, next) => {
    const who = await authenticate(c.req.raw.headers);
    if (!who) return c.json({ code: "unauthenticated" }, 401);
    const tenantId = c.req.header("x-kumibase-tenant") ?? opts.singleTenantId;
    if (!tenantId) return c.json({ code: "tenant_required" }, 400);
    const membership = (await store.membershipsOf(who.userId)).find((m) => m.tenantId === tenantId);
    // 所属していないテナントは、存在しないのと同じ応答にする
    if (!membership) return c.json({ code: "not_found" }, 404);
    c.set("userId", who.userId);
    c.set("membership", membership);
    return next();
  });

  /** 新しいユーザーとして招待を受諾する */
  app.post("/api/invitations/accept", async (c) => {
    const body = await c.req.json<{ token: string; name: string; password: string }>();
    const inv = await store.findPendingInvitationByTokenHash(await sha256(body.token), now());
    if (!inv) return c.json({ code: "invalid_invitation" }, 400);
    const res = await auth.api.signUpEmail({
      body: { email: inv.email, name: body.name, password: body.password },
      returnHeaders: true,
    });
    await store.acceptInvitation(inv, res.response.user.id, now());
    return c.json({ userId: res.response.user.id, tenantId: inv.tenantId }, 201, {
      "set-cookie": res.headers.get("set-cookie") ?? "",
    });
  });

  /** すでにアカウントを持つ人(2社目に招待された社労士など)が、ログインしたうえで受諾する */
  app.post("/api/invitations/accept-existing", async (c) => {
    const who = await authenticate(c.req.raw.headers);
    if (!who) return c.json({ code: "unauthenticated" }, 401);
    const { token } = await c.req.json<{ token: string }>();
    const inv = await store.findPendingInvitationByTokenHash(await sha256(token), now());
    if (!inv || inv.email.toLowerCase() !== who.email.toLowerCase()) return c.json({ code: "invalid_invitation" }, 400);
    await store.acceptInvitation(inv, who.userId, now());
    return c.json({ tenantId: inv.tenantId }, 200);
  });

  app.get("/api/me/tenants", async (c) => {
    const who = await authenticate(c.req.raw.headers);
    if (!who) return c.json({ code: "unauthenticated" }, 401);
    return c.json(
      (await store.membershipsOf(who.userId)).map((m) => ({ tenantId: m.tenantId, kind: m.kind, roles: m.roles })),
    );
  });

  app.get("/api/employees", requireTenant, async (c) => {
    const m = c.get("membership");
    // 業務の認可の例: 従業員の一覧は roles に member.view を持つ人だけ
    if (!m.roles.includes("member.view")) return c.json({ code: "forbidden" }, 403);
    return c.json(await store.employeesOf(m.tenantId));
  });

  return app;
}
