import { expect, it, vi } from "vitest";

import { configuredMail } from "./mail.ts";

it("所属一覧用の認証境界は表示名とメールだけを返し、パスワード等を公開しない", async () => {
  const db = openSqlite(":memory:");
  db.migrate();
  try {
    const auth = createBetterAuth({
      db: db.db,
      provider: "sqlite",
      schema,
      transaction: false,
      baseUrl: "http://localhost",
      secret: "a-long-test-secret-with-enough-characters",
      mail: configuredMail({}),
      allowsUserCreation: async () => true,
      ipAddressHeaders: [],
    });
    const created = await auth.gateway.createPasswordUser({
      email: "advisor@example.test",
      name: "外部担当",
      password: "correct horse battery staple",
    });
    expect(await auth.gateway.lookupUser?.(created.userId)).toEqual({
      name: "外部担当",
      email: "advisor@example.test",
    });
    expect(await auth.gateway.lookupUser?.(crypto.randomUUID())).toBeNull();
  } finally {
    db.close();
  }
});

it("メール未設定のpassword resetはアカウントの有無に関係なく明示拒否する", async () => {
  const db = openSqlite(":memory:");
  db.migrate();
  try {
    const auth = createBetterAuth({
      db: db.db,
      provider: "sqlite",
      schema,
      transaction: false,
      baseUrl: "http://localhost",
      secret: "a-long-test-secret-with-enough-characters",
      mail: configuredMail({}),
      allowsUserCreation: async () => false,
      ipAddressHeaders: [],
    });
    const response = await auth.handler(
      new Request("http://localhost/api/auth/request-password-reset", {
        method: "POST",
        headers: { origin: "http://localhost", "content-type": "application/json" },
        body: JSON.stringify({ email: "unknown@example.test" }),
      }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "mail_not_configured" });
  } finally {
    db.close();
  }
});

it("設定なしでは秘密をログへ出さず明示的に拒否する", async () => {
  const spy = vi.spyOn(console, "warn");
  await expect(
    configuredMail({}).send({ to: "worker@example.test", subject: "reset", text: "SECRET" }),
  ).rejects.toMatchObject({ code: "mail_not_configured" });
  expect(spy).not.toHaveBeenCalled();
  spy.mockRestore();
});
it("HTTPゲートウェイへ送り、失敗本文をログへ漏らさない", async () => {
  const calls: Request[] = [];
  const mail = configuredMail(
    { endpoint: "https://mail.example.test/send", token: "key", from: "hr@example.test" },
    async (url, init) => {
      calls.push(new Request(url, init));
      return new Response(null, { status: 204 });
    },
  );
  await mail.send({ to: "worker@example.test", subject: "招待", text: "token" });
  expect(calls[0]?.headers.get("authorization")).toBe("Bearer key");
  expect(await calls[0]?.json()).toEqual({
    from: "hr@example.test",
    to: "worker@example.test",
    subject: "招待",
    text: "token",
  });
  expect(() => configuredMail({ endpoint: "http://mail.example.test", from: "a@example.test" })).toThrow(/HTTPS/);
});
import { createBetterAuth } from "@kumibase/auth-better-auth";
import { openSqlite } from "@kumibase/db-sqlite/node";
import * as schema from "@kumibase/db-sqlite/schema";
