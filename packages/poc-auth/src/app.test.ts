import { findPgBin } from "@kumibase/poc-db/test-setup";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { sha256 } from "./app.ts";
import { type AuthHarness, BASE_URL, d1Auth, pgAuth, sqliteAuth, T1, T2 } from "./test-harness.ts";

/**
 * 認証・セッション・組織分離の契約テスト。同じテストを PostgreSQL・SQLite・D1 で走らせる。
 * 複数テナントにまたがるもの(社労士など)は、複数テナントを扱える PostgreSQL でだけ走らせる。
 */
const pgBin = findPgBin();
const harnesses: [string, () => Promise<AuthHarness>][] = [
  ["sqlite", sqliteAuth],
  ["d1", d1Auth],
  ...(pgBin ? ([["postgres", () => pgAuth(pgBin)]] as [string, () => Promise<AuthHarness>][]) : []),
];

const PASSWORD = "correct horse battery staple";

/** Cookie を保持する簡単なクライアント */
function client(h: AuthHarness, ip = "203.0.113.1") {
  let cookie = "";
  const request = async (
    path: string,
    init: { method?: string; body?: unknown; headers?: Record<string, string>; origin?: string } = {},
  ) => {
    const headers: Record<string, string> = { "x-forwarded-for": ip, ...(cookie ? { cookie } : {}), ...init.headers };
    if (init.body !== undefined) headers["content-type"] = "application/json";
    if ((init.method ?? "GET") !== "GET") headers.origin = init.origin ?? BASE_URL;
    const res = await h.app.request(`${BASE_URL}${path}`, {
      method: init.method ?? "GET",
      headers,
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const set = res.headers.getSetCookie();
    if (set.length) {
      const jar = new Map(
        cookie
          .split("; ")
          .filter(Boolean)
          .map((c) => [c.split("=")[0]!, c] as const),
      );
      for (const s of set) {
        const pair = s.split(";")[0]!;
        const [k, v] = [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)];
        if (v === "" || /max-age=0/i.test(s)) jar.delete(k);
        else jar.set(k, pair);
      }
      cookie = [...jar.values()].join("; ");
    }
    return res;
  };
  return { request, clearCookies: () => (cookie = "") };
}

async function invite(
  h: AuthHarness,
  tenantId: string,
  email: string,
  roles: string[],
  kind: "employee" | "external" | "bootstrap_admin" = "employee",
) {
  const token = crypto.randomUUID();
  await h.store.createInvitation({
    tenantId,
    email,
    kind,
    employeeId: null,
    roles,
    tokenHash: await sha256(token),
    expiresAt: Date.now() + 86_400_000,
  });
  return token;
}

describe.each(harnesses)("%s", (_name, make) => {
  let h: AuthHarness;
  beforeAll(async () => {
    h = await make();
  }, 60_000);
  afterAll(async () => h?.close());

  it("HTTP からの公開サインアップは拒否する", async () => {
    const res = await client(h).request("/api/auth/sign-up/email", {
      method: "POST",
      body: { email: "x@example.com", password: PASSWORD, name: "x" },
    });
    expect(res.status).toBe(403);
  });

  it("招待の無いメールアドレスでは、サーバー内からでもユーザーを作れない", async () => {
    await expect(
      h.auth.api.signUpEmail({ body: { email: "nobody@example.com", password: PASSWORD, name: "n" } }),
    ).rejects.toThrow(/invitation/i);
  });

  it("初期管理者の招待を受諾すると、ログインした状態で管理者の所属ができる", async () => {
    const token = await invite(h, T1, "admin@example.com", ["admin", "member.view"], "bootstrap_admin");
    const c = client(h);
    const res = await c.request("/api/invitations/accept", {
      method: "POST",
      body: { token, name: "管理者", password: PASSWORD },
    });
    expect(res.status).toBe(201);
    const tenants = await (await c.request("/api/me/tenants")).json();
    expect(tenants).toEqual([{ tenantId: T1, kind: "employee", roles: ["admin", "member.view"] }]);
    // 同じ招待は二度使えない
    const again = await client(h).request("/api/invitations/accept", {
      method: "POST",
      body: { token, name: "2", password: PASSWORD },
    });
    expect(again.status).toBe(400);
  });

  it("招待で作ったユーザーはメールアドレスの確認が済んでいる", async () => {
    const token = await invite(h, T1, "member@example.com", []);
    await client(h).request("/api/invitations/accept", {
      method: "POST",
      body: { token, name: "従業員", password: PASSWORD },
    });
    const c = client(h);
    await c.request("/api/auth/sign-in/email", {
      method: "POST",
      body: { email: "member@example.com", password: PASSWORD },
    });
    const session = (await (await c.request("/api/auth/get-session")).json()) as { user: { emailVerified: boolean } };
    expect(session.user.emailVerified).toBe(true);
  });

  it("他サイトの Origin からの受諾・ログインは拒否する(CSRF)", async () => {
    const token = await invite(h, T1, "csrf@example.com", []);
    const res = await client(h).request("/api/invitations/accept", {
      method: "POST",
      body: { token, name: "x", password: PASSWORD },
      origin: "https://evil.example",
    });
    expect(res.status).toBe(403);
    // ブラウザは他サイトからの fetch に Fetch Metadata を付ける。Better Auth はそれを見て Origin を照合する
    const browserCrossSite = { "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" };
    const signIn = await client(h).request("/api/auth/sign-in/email", {
      method: "POST",
      body: { email: "admin@example.com", password: PASSWORD },
      origin: "https://evil.example",
      headers: browserCrossSite,
    });
    expect(signIn.status).toBe(403);
    // Content-Type が text/plain でも同じ
    const plain = await h.app.request(`${BASE_URL}/api/invitations/accept`, {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "text/plain" },
      body: JSON.stringify({ token, name: "x", password: PASSWORD }),
    });
    expect(plain.status).toBe(403);
  });

  it("ログイン・ログアウトとセッション", async () => {
    const c = client(h, "198.51.100.7");
    expect(
      (
        await c.request("/api/auth/sign-in/email", {
          method: "POST",
          body: { email: "admin@example.com", password: "wrong password!!" },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await c.request("/api/auth/sign-in/email", {
          method: "POST",
          body: { email: "admin@example.com", password: PASSWORD },
        })
      ).status,
    ).toBe(200);
    expect((await c.request("/api/me/tenants")).status).toBe(200);
    await c.request("/api/auth/sign-out", { method: "POST", body: {} });
    expect((await c.request("/api/me/tenants")).status).toBe(401);
  });

  it("同じ IP からのログインの試行は回数で制限する(DB に記録)", async () => {
    const c = client(h, "192.0.2.99");
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++)
      statuses.push(
        (
          await c.request("/api/auth/sign-in/email", {
            method: "POST",
            body: { email: "admin@example.com", password: "wrong password!!" },
          })
        ).status,
      );
    expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
    expect(statuses.slice(3)).toContain(429);
  });

  it("パスワードの再設定は差し替え可能なメール送信を使い、既存のセッションを失効させる", async () => {
    const old = client(h, "198.51.100.20");
    await old.request("/api/auth/sign-in/email", {
      method: "POST",
      body: { email: "member@example.com", password: PASSWORD },
    });
    const before = h.mails.length;
    await client(h).request("/api/auth/request-password-reset", {
      method: "POST",
      body: { email: "member@example.com", redirectTo: `${BASE_URL}/reset` },
    });
    await new Promise((r) => setTimeout(r, 50));
    const mail = h.mails.slice(before).find((m) => m.to === "member@example.com");
    expect(mail).toBeDefined();
    const token = /reset-password\/([^?\s]+)/.exec(mail!.text)![1]!;
    const newPassword = "another long passphrase 42";
    expect(
      (await client(h).request("/api/auth/reset-password", { method: "POST", body: { token, newPassword } })).status,
    ).toBe(200);
    expect((await old.request("/api/me/tenants")).status).toBe(401);
    const c = client(h, "198.51.100.21");
    expect(
      (
        await c.request("/api/auth/sign-in/email", {
          method: "POST",
          body: { email: "member@example.com", password: newPassword },
        })
      ).status,
    ).toBe(200);
  });

  it("認証と認可は別: ログインしていても、権限が無ければ業務データは見えない", async () => {
    const member = client(h, "198.51.100.30");
    await member.request("/api/auth/sign-in/email", {
      method: "POST",
      body: { email: "member@example.com", password: "another long passphrase 42" },
    });
    expect((await member.request("/api/employees", { headers: { "x-kumibase-tenant": T1 } })).status).toBe(403);
    const admin = client(h, "198.51.100.31");
    await admin.request("/api/auth/sign-in/email", {
      method: "POST",
      body: { email: "admin@example.com", password: PASSWORD },
    });
    const res = await admin.request("/api/employees", { headers: { "x-kumibase-tenant": T1 } });
    expect(await res.json()).toEqual([{ id: "e1", name: "山田" }]);
  });

  it("所属していないテナントを指定すると、存在しないのと同じ応答になる", async () => {
    const admin = client(h, "198.51.100.32");
    await admin.request("/api/auth/sign-in/email", {
      method: "POST",
      body: { email: "admin@example.com", password: PASSWORD },
    });
    expect((await admin.request("/api/employees", { headers: { "x-kumibase-tenant": T2 } })).status).toBe(404);
  });

  it.runIf(_name === "postgres")("外部ユーザー(社労士)は複数の会社に属し、指定した会社のデータだけを見る", async () => {
    const t1 = await invite(h, T1, "sharoushi@example.com", ["member.view"], "external");
    const c = client(h, "198.51.100.40");
    expect(
      (
        await c.request("/api/invitations/accept", {
          method: "POST",
          body: { token: t1, name: "社労士", password: PASSWORD },
        })
      ).status,
    ).toBe(201);
    // 2社目の招待は、ログインしたうえで受諾する(新しいアカウントは作らない)
    const t2 = await invite(h, T2, "sharoushi@example.com", ["member.view"], "external");
    expect((await c.request("/api/invitations/accept-existing", { method: "POST", body: { token: t2 } })).status).toBe(
      200,
    );
    expect(((await (await c.request("/api/me/tenants")).json()) as unknown[]).length).toBe(2);
    expect(await (await c.request("/api/employees", { headers: { "x-kumibase-tenant": T1 } })).json()).toEqual([
      { id: "e1", name: "山田" },
    ]);
    expect(await (await c.request("/api/employees", { headers: { "x-kumibase-tenant": T2 } })).json()).toEqual([
      { id: "e2", name: "佐藤" },
    ]);
  });

  it.runIf(_name === "postgres")("別のメールアドレス宛ての招待は、ログインしていても受諾できない", async () => {
    const token = await invite(h, T2, "someone-else@example.com", ["admin"]);
    const admin = client(h, "198.51.100.50");
    await admin.request("/api/auth/sign-in/email", {
      method: "POST",
      body: { email: "admin@example.com", password: PASSWORD },
    });
    expect((await admin.request("/api/invitations/accept-existing", { method: "POST", body: { token } })).status).toBe(
      400,
    );
    expect((await admin.request("/api/employees", { headers: { "x-kumibase-tenant": T2 } })).status).toBe(404);
  });
});
