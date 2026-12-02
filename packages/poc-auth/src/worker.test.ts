import { readFileSync } from "node:fs";
import { join } from "node:path";

import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, expect, it } from "vitest";

import { sha256 } from "./app.ts";

/**
 * Workers の実行環境(workerd)で Better Auth が動くことを確かめる(D1 を使う)。
 * PoC のアプリを esbuild でまとめ、miniflare の workerd 上で動かす。
 */
const BASE = "https://kumibase.example";
let mf: Miniflare;

beforeAll(async () => {
  const out = await build({
    entryPoints: [join(import.meta.dirname, "worker.ts")],
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    conditions: ["workerd", "worker", "browser"],
    mainFields: ["browser", "module", "main"],
    external: ["node:*", "cloudflare:*"],
    write: false,
    logLevel: "silent",
  });
  mf = new Miniflare({
    // バンドルの中の動的 import を miniflare にたどらせないよう、モジュールを明示して渡す
    modules: [{ type: "ESModule", path: "worker.mjs", contents: out.outputFiles[0]!.text }],
    compatibilityDate: "2026-08-04",
    compatibilityFlags: ["nodejs_compat"],
    d1Databases: ["DB"],
    bindings: { BASE_URL: BASE, AUTH_SECRET: "workerd-secret-workerd-secret-0123456789", TENANT_ID: "tenant-1" },
  });
  const db = await mf.getD1Database("DB");
  const ddl = readFileSync(join(import.meta.dirname, "..", "migrations", "sqlite", "0000_init.sql"), "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const s of ddl) await db.prepare(s).run();
  await db.prepare("CREATE TABLE tx_guard (ok INTEGER NOT NULL CHECK (ok = 1))").run();
  await db.prepare("INSERT INTO tenants (id, name) VALUES ('tenant-1', '会社1')").run();
  await db.prepare("INSERT INTO employees (id, tenant_id, name) VALUES ('e1', 'tenant-1', '山田')").run();
  await db
    .prepare(
      "INSERT INTO invitations (id, tenant_id, email, kind, employee_id, roles, token_hash, expires_at) VALUES ('i1', 'tenant-1', 'admin@example.com', 'bootstrap_admin', NULL, ?, ?, ?)",
    )
    .bind(JSON.stringify(["admin", "member.view"]), await sha256("setup-token"), Date.now() + 86_400_000)
    .run();
}, 60_000);
afterAll(async () => mf?.dispose());

it("workerd 上で、招待の受諾・ログイン・業務データの取得ができる", async () => {
  const post = (path: string, body: unknown, cookie = "") =>
    mf.dispatchFetch(`${BASE}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE,
        "cf-connecting-ip": "203.0.113.5",
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    });
  const accepted = await post("/api/invitations/accept", {
    token: "setup-token",
    name: "管理者",
    password: "correct horse battery staple",
  });
  expect(accepted.status).toBe(201);
  const started = performance.now();
  const signIn = await post("/api/auth/sign-in/email", {
    email: "admin@example.com",
    password: "correct horse battery staple",
  });
  const signInMs = Math.round(performance.now() - started);
  expect(signIn.status).toBe(200);
  const cookie = signIn.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  expect(cookie).toContain("kumibase.session_token");
  const employees = await mf.dispatchFetch(`${BASE}/api/employees`, { headers: { cookie } });
  expect(await employees.json()).toEqual([{ id: "e1", name: "山田" }]);
  console.log(`[workerd] ログイン(scrypt の検証を含む)の所要 ${signInMs}ms`);
});
