import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { readMigrationStatements } from "@kumibase/db-sqlite/node";
import { Miniflare, type MiniflareOptions } from "miniflare";
import { createBuilder } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Workers の入口を、Vite でビルドした成果物のまま workerd(miniflare)で動かす(ADR-0015)。
 * 配備されるものと同じバンドルで、初期登録 → 招待の受諾 → 従業員の登録 → 監査ログの検証が通ることを確かめる。
 */
const APP = join(import.meta.dirname, "..");
const BASE = "https://kumibase.example";
const SETUP_TOKEN = "worker-setup-token";
let mf: Miniflare;
let workerOptions: MiniflareOptions;
const webhookDeliveries: { body: string; signature: string | null }[] = [];

beforeAll(async () => {
  // CLI の vite build と同じく、画面と Worker の両方の環境をビルドする(build() は1つの環境しかビルドしない)
  const builder = await createBuilder({ root: APP, logLevel: "silent" });
  await builder.buildApp();
  const out = join(APP, "dist", "kumibase");
  const modules = readdirSync(join(out, "assets"))
    .filter((f) => f.endsWith(".js"))
    .map((f) => ({ type: "ESModule" as const, path: join(out, "assets", f) }));
  // 互換日付・フラグは、ビルドが wrangler.jsonc から書き出した設定から読む(値を2か所に書かない)
  const deployed: unknown = JSON.parse(readFileSync(join(out, "wrangler.json"), "utf8"));
  if (
    typeof deployed !== "object" ||
    deployed === null ||
    !("compatibility_date" in deployed) ||
    typeof deployed.compatibility_date !== "string" ||
    !("compatibility_flags" in deployed) ||
    !Array.isArray(deployed.compatibility_flags)
  ) {
    throw new Error("dist/kumibase/wrangler.json has no compatibility settings");
  }
  const compatibilityFlags = deployed.compatibility_flags.filter((f): f is string => typeof f === "string");
  workerOptions = {
    modules: [{ type: "ESModule", path: join(out, "index.js") }, ...modules],
    modulesRoot: out,
    compatibilityDate: deployed.compatibility_date,
    compatibilityFlags,
    d1Databases: ["DB"],
    r2Buckets: ["LOGS"],
    outboundService: async (request: {
      url: string;
      text(): Promise<string>;
      headers: { get(name: string): string | null };
    }) => {
      if (new URL(request.url).hostname !== "hooks.example.test") throw new Error("unexpected_test_egress");
      webhookDeliveries.push({ body: await request.text(), signature: request.headers.get("x-kumibase-signature") });
      return new Response(null, { status: 204 });
    },
    bindings: {
      KUMIBASE_PERSONNEL_KEY: "A".repeat(43),
      BETTER_AUTH_SECRET: "worker-secret-worker-secret-worker-0123",
      KUMIBASE_SETUP_TOKEN: SETUP_TOKEN,
      KUMIBASE_BASE_URL: BASE,
      KUMIBASE_WEBHOOK_HOSTS: "hooks.example.test",
    },
  };
  mf = new Miniflare(workerOptions);
  const db = await mf.getD1Database("DB");
  for (const statement of readMigrationStatements()) await db.prepare(statement).run();
}, 120_000);
afterAll(async () => mf?.dispose());

async function runtimeEvents(): Promise<Record<string, unknown>[]> {
  const bucket = await mf.getR2Bucket("LOGS");
  const listed = await bucket.list({ prefix: "runtime/v1/" });
  const events: Record<string, unknown>[] = [];
  for (const object of listed.objects) {
    const stored = await bucket.get(object.key);
    const payload: unknown = stored ? await stored.json() : null;
    if (payload && typeof payload === "object" && !Array.isArray(payload))
      events.push(Object.fromEntries(Object.entries(payload)));
  }
  return events;
}

describe("Workers の入口(workerd + D1)", () => {
  let cookie = "";
  const call = async (method: string, path: string, json?: unknown, extraHeaders: Record<string, string> = {}) => {
    const headers: Record<string, string> = {
      "cf-connecting-ip": "203.0.113.9",
      ...(cookie ? { cookie } : {}),
      ...extraHeaders,
    };
    if (method !== "GET") headers.origin = BASE;
    if (json !== undefined) headers["content-type"] = "application/json";
    const res = await mf.dispatchFetch(`${BASE}${path}`, {
      method,
      headers,
      ...(json === undefined ? {} : { body: JSON.stringify(json) }),
    });
    const set = res.headers.getSetCookie();
    if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
    const text = await res.text();
    if (res.status >= 400) {
      expect(res.headers.get("content-type")).toMatch(/^application\/problem\+json/);
      expect(JSON.parse(text)).toMatchObject({
        status: res.status,
        type: expect.stringMatching(/^https:\/\/kumibase.example\/api\/problems\//),
        instance: expect.stringMatching(/^urn:uuid:/),
      });
    }
    return { status: res.status, json: text ? (JSON.parse(text) as Record<string, unknown>) : null };
  };

  it("初期登録 → 招待の受諾 → 従業員の登録 → 監査ログの検証", async () => {
    expect((await call("GET", "/api/employees")).json).toMatchObject({ code: "unauthenticated", status: 401 });
    expect(
      (await call("POST", "/api/setup", { setupToken: "wrong", tenantName: "テスト", adminEmail: "admin@example.com" }))
        .json,
    ).toMatchObject({ code: "invalid_setup_token", status: 403 });
    expect((await call("GET", "/api/setup")).json).toEqual({ required: true });
    const setup = await call("POST", "/api/setup", {
      setupToken: SETUP_TOKEN,
      tenantName: "株式会社ワーカー",
      adminEmail: "admin@example.com",
    });
    expect(setup.status).toBe(201);
    const accepted = await call("POST", "/api/invitations/accept", {
      token: setup.json!.invitationToken,
      name: "管理者",
      password: "correct horse battery staple",
    });
    expect(accepted.status).toBe(201);
    expect(cookie).toContain("kumibase.session_token");
    const registered = await call("POST", "/api/employees", {
      employeeCode: "0001",
      name: "山田 太郎",
      hireDate: "2026-04-01",
    });
    expect(registered.status).toBe(201);
    const unconfiguredLeave = await call(
      "GET",
      `/api/attendance/employees/${String(registered.json!.id)}/leave?asOf=2026-04-01`,
    );
    expect(unconfiguredLeave.status).toBe(409);
    expect(unconfiguredLeave.json).toMatchObject({
      code: "employment_not_effective",
      detail: expect.stringContaining("雇用条件と適用開始日"),
    });
    expect((await call("GET", "/api/audit/verification")).json).toMatchObject({ ok: true });
    expect((await call("GET", "/.well-known/kumibase")).json).toMatchObject({ product: "kumibase" });
  });
  it("外部APIの期限付き認証・失効と、署名付きWebhookをD1の配布バンドルで扱う", async () => {
    const issued = await call("POST", "/api/integrations/tokens", {
      name: "Worker API",
      scopes: ["employees:read"],
      expiresAt: Math.floor(Date.now() / 1000) + 86400,
    });
    expect(issued.status).toBe(200);
    const secret = String(issued.json!.secret);
    const listed = await mf.dispatchFetch(BASE + "/api/external/v1/employees", {
      headers: { authorization: `Bearer ${secret}`, "accept-language": "en" },
    });
    expect(listed.status).toBe(200);
    expect(listed.headers.get("cache-control")).toBe("no-store");
    expect(await listed.json()).toMatchObject({ total: 1 });
    const hook = await call("POST", "/api/integrations/webhooks", {
      name: "Worker events",
      url: "https://hooks.example.test/events",
      events: ["employee.register"],
      enabled: true,
      expectedVersion: null,
    });
    expect(hook.status).toBe(200);
    const newEmployee = await call("POST", "/api/employees", {
      employeeCode: "WH001",
      name: "Webhook worker fixture",
      hireDate: "2026-04-01",
    });
    expect(newEmployee.status).toBe(201);
    await expect.poll(() => webhookDeliveries.length).toBeGreaterThan(0);
    const sent = webhookDeliveries.at(-1)!;
    expect(sent.signature).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    expect(JSON.parse(sent.body)).toMatchObject({ type: "employee.register", apiVersion: "v1" });
    expect(sent.body).not.toContain("Webhook worker fixture");
    const token: unknown = issued.json!.token;
    if (!token || typeof token !== "object" || !("id" in token) || typeof token.id !== "string")
      throw new Error("invalid_test_token");
    expect((await call("POST", `/api/integrations/tokens/${token.id}/revoke`)).status).toBe(200);
    const revoked = await mf.dispatchFetch(BASE + "/api/external/v1/employees", {
      headers: { authorization: `Bearer ${secret}` },
    });
    expect(revoked.status).toBe(401);
    await revoked.body?.cancel();
    expect(JSON.stringify(await runtimeEvents())).not.toContain(secret);
  });
  it("配布用バンドルのまま、設定・暗号化台帳・本人打刻・再送・集計を扱う", async () => {
    const adminCookie = cookie;
    const employees = (await call("GET", "/api/employees")).json as unknown as { id: string }[];
    const employeeId = employees[0]!.id;
    const w = await call("POST", "/api/workplaces", { name: "本社", specialMeasure: false, timeZone: "Asia/Tokyo" });
    expect(w.status).toBe(201);
    const workplaceId = String(w.json!.id);
    const sys = await call("POST", "/api/attendance/work-systems", {
      name: "固定",
      effectiveFrom: "2026-04-01",
      definition: { kind: "fixed", schedule: { start: 32400, end: 64800, breakSeconds: 3600 } },
    });
    expect(sys.status).toBe(201);
    expect(
      (
        await call("PUT", `/api/employees/${employeeId}/employment`, {
          effectiveFrom: "2026-04-01",
          workplaceId,
          departmentId: null,
          jobTitle: null,
          employmentType: "regular",
          expectedVersion: null,
        })
      ).status,
    ).toBe(200);
    const unassignedLeave = await call("GET", `/api/attendance/employees/${employeeId}/leave?asOf=2026-04-01`);
    expect(unassignedLeave.status).toBe(409);
    expect(unassignedLeave.json).toMatchObject({ code: "attendance_not_effective" });
    expect(
      (
        await call("PUT", `/api/workplaces/${workplaceId}/work-rule`, {
          effectiveFrom: "2026-04-01",
          weekStart: 1,
          closingDay: 0,
          autoDeductBreak: false,
          legalHoliday: { kind: "weekday", day: 0 },
          expectedVersion: null,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call("PUT", `/api/workplaces/${workplaceId}/holiday-calendar`, {
          effectiveFrom: "2026-04-01",
          weekdays: [0, 6],
          includeNationalHolidays: false,
          expectedVersion: null,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call("PUT", `/api/employees/${employeeId}/attendance-assignment`, {
          effectiveFrom: "2026-04-01",
          workSystemId: sys.json!.id,
          leaveGrantClass: "full",
          leaveGrantMethod: "hire_date",
          weeklyWorkdays: 5,
          expectedVersion: null,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call("PUT", `/api/employees/${employeeId}/personnel`, {
          birthDate: "1990-01-01",
          gender: "female",
          address: "東京都",
          retireReason: null,
          expectedVersion: null,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call("POST", `/api/workplaces/${workplaceId}/supported-scope`, {
          conditions: {
            generalIndustry: true,
            ordinaryWorkers: true,
            noOtherEmployerHours: true,
            weeklyHoliday: true,
            hireDateLeave: true,
          },
          reference: "配布形態の検証用に適用条件を確認",
          idempotencyKey: "worker-scope-confirmation",
        })
      ).status,
    ).toBe(200);
    const invited = await call("POST", "/api/invitations", {
      email: "worker-member@example.com",
      kind: "employee",
      roles: ["member"],
      employeeId,
    });
    expect(invited.status).toBe(201);
    cookie = "";
    expect(
      (
        await call("POST", "/api/invitations/accept", {
          token: String(invited.json!.url).split("/invite/")[1],
          name: "従業員",
          password: "correct horse battery staple",
        })
      ).status,
    ).toBe(201);
    expect((await call("GET", "/api/attendance/clock")).json).toMatchObject({ now: expect.any(Number) });
    expect((await call("GET", `/api/attendance/employees/${employeeId}/context`)).json).toMatchObject({
      employeeId,
      canPunch: true,
      currentWorkplaceId: workplaceId,
    });
    expect((await call("GET", `/api/employees/${employeeId}/shifts?from=2026-04-01&to=2026-04-30`)).json).toEqual([]);
    const first = await call(
      "POST",
      "/api/attendance/punches",
      { kind: "clock_in" },
      { "idempotency-key": "worker-clock-in" },
    );
    expect(first.status).toBe(201);
    expect(first.json!.employeeId).toBe(employeeId);
    expect(
      (await call("POST", "/api/attendance/punches", { kind: "clock_in" }, { "idempotency-key": "worker-clock-in" }))
        .json,
    ).toEqual(first.json);
    expect((await call("GET", `/api/employees/${employeeId}/personnel`)).status).toBe(403);
    const local = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const month = local.slice(0, 7);
    const report = await call(
      "GET",
      `/api/attendance/employees/${employeeId}/monthly?workplaceId=${workplaceId}&month=${month}`,
    );
    expect(report.status).toBe(200);
    expect(report.json!.totals).toMatchObject({ workedSeconds: 0 });
    cookie = adminCookie;
    expect((await call("GET", `/api/employees/${employeeId}/personnel`)).json).toMatchObject({
      birthDate: "1990-01-01",
      address: "東京都",
    });
    expect((await call("GET", "/api/audit/verification")).json).toMatchObject({ ok: true });
    const db = await mf.getD1Database("DB"),
      rows = (
        await db
          .prepare("SELECT address, birth_date FROM employee_personnel WHERE employee_id = ?")
          .bind(employeeId)
          .all()
      ).results;
    expect(rows[0]!.address).toMatch(/^v1\./);
    expect(rows[0]!.birth_date).toMatch(/^v1\./);
  });
});

describe("Workers の API 構築前のエラー", () => {
  it.each(["missing-secret", "invalid-public-url", "invalid-personnel-key"])(
    "%s でも Problem Details を返す",
    async (scenario) => {
      const bindings: Record<string, string> = {
        BETTER_AUTH_SECRET: "worker-secret-worker-secret-worker-0123",
        KUMIBASE_SETUP_TOKEN: SETUP_TOKEN,
        KUMIBASE_BASE_URL: BASE,
        KUMIBASE_PERSONNEL_KEY: "A".repeat(43),
      };
      if (scenario === "missing-secret") delete bindings.BETTER_AUTH_SECRET;
      if (scenario === "invalid-public-url") bindings.KUMIBASE_BASE_URL = "not-a-url-secret";
      if (scenario === "invalid-personnel-key") bindings.KUMIBASE_PERSONNEL_KEY = "invalid-secret-key";
      await mf.setOptions({ ...workerOptions, bindings });
      try {
        const response = await mf.dispatchFetch(`${BASE}/api/setup?secret=not-public`);
        expect(response.status).toBe(500);
        expect(response.headers.get("content-type")).toContain("application/problem+json");
        expect(response.headers.get("content-language")).toBe("ja");
        const body = await response.text();
        expect(JSON.parse(body)).toMatchObject({
          status: 500,
          code: "internal_error",
          type: `${BASE}/api/problems/internal_error`,
          instance: expect.stringMatching(/^urn:uuid:/),
        });
        expect(body).not.toMatch(/not-a-url-secret|invalid-secret-key|not-public|BETTER_AUTH_SECRET/);
        const english = await mf.dispatchFetch(`${BASE}/api/setup?secret=not-public`, {
          headers: { "accept-language": "en-US" },
        });
        expect(english.status).toBe(500);
        expect(english.headers.get("content-language")).toBe("en");
        expect(english.headers.get("vary")).toContain("Accept-Language");
        const englishBody = await english.text();
        expect(JSON.parse(englishBody)).toMatchObject({
          code: "internal_error",
          status: 500,
          type: `${BASE}/api/problems/internal_error`,
        });
        expect(englishBody).not.toMatch(
          /[ぁ-んァ-ヶ一-龠]|not-a-url-secret|invalid-secret-key|not-public|BETTER_AUTH_SECRET/u,
        );
        const identity: unknown = JSON.parse(body);
        if (!identity || typeof identity !== "object" || !("instance" in identity)) throw new Error("missing identity");
        await expect
          .poll(async () => (await runtimeEvents()).find((event) => event.correlationId === identity.instance))
          .toMatchObject({
            event: "http",
            status: 500,
            outcome: "exception",
            problemCode: "internal_error",
            route: "setupRequired",
          });
        expect(JSON.stringify(await runtimeEvents())).not.toMatch(
          /not-a-url-secret|invalid-secret-key|not-public|BETTER_AUTH_SECRET/,
        );
      } finally {
        await mf.setOptions({
          ...workerOptions,
          bindings: {
            BETTER_AUTH_SECRET: "worker-secret-worker-secret-worker-0123",
            KUMIBASE_SETUP_TOKEN: SETUP_TOKEN,
            KUMIBASE_BASE_URL: BASE,
            KUMIBASE_PERSONNEL_KEY: "A".repeat(43),
          },
        });
      }
    },
  );
});

describe("Workers execution events in real R2", () => {
  it("records HTTP 200 and handled 401 without URL query, headers or response body", async () => {
    const first = await mf.dispatchFetch(`${BASE}/api/setup?token=private-query`, {
      headers: { authorization: "Bearer private-auth" },
    });
    expect(first.status).toBe(200);
    await first.text();
    const denied = await mf.dispatchFetch(`${BASE}/api/employees?email=private-email@example.test`);
    expect(denied.status).toBe(401);
    const body: unknown = await denied.json();
    if (!body || typeof body !== "object" || !("instance" in body)) throw new Error("missing problem identity");
    await expect
      .poll(async () => (await runtimeEvents()).find((event) => event.correlationId === body.instance))
      .toMatchObject({ event: "http", status: 401, outcome: "client_error", problemCode: "unauthenticated" });
    await expect
      .poll(async () => (await runtimeEvents()).some((event) => event.status === 200 && event.outcome === "ok"))
      .toBe(true);
    expect(JSON.stringify(await runtimeEvents())).not.toMatch(
      /private-query|private-auth|private-email|admin@example|worker-member@example|山田|東京都/,
    );
  });
  it("records successful scheduled work after archive/check completion", async () => {
    const worker = await mf.getWorker();
    const result = await worker.scheduled({ cron: "* * * * *" });
    expect(result.outcome).toBe("ok");
    await expect
      .poll(async () => (await runtimeEvents()).some((event) => event.event === "scheduled" && event.outcome === "ok"))
      .toBe(true);
  });
  it("retains the existing behavior when the optional LOGS binding is absent", async () => {
    await mf.setOptions({ ...workerOptions, r2Buckets: [] });
    try {
      const response = await mf.dispatchFetch(`${BASE}/api/setup`);
      expect(response.status).toBe(200);
      await response.text();
    } finally {
      await mf.setOptions(workerOptions);
    }
  });
  it("records failed scheduled work when audit corruption is detected, even after notification", async () => {
    const db = await mf.getD1Database("DB");
    await db.prepare("DROP TRIGGER audit_events_seal_only").run();
    await db.prepare(`UPDATE audit_events SET data='{"tampered":true}' WHERE seq=1`).run();
    const worker = await mf.getWorker();
    const result = await worker.scheduled({ cron: "* * * * *" });
    expect(result.outcome).toBe("exception");
    await expect
      .poll(async () =>
        (await runtimeEvents()).some((event) => event.event === "scheduled" && event.outcome === "exception"),
      )
      .toBe(true);
    expect(JSON.stringify(await runtimeEvents())).not.toContain("tampered");
  });
});
