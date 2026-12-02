import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { twoFactor } from "better-auth/plugins";

import type { MailSender, PlatformStore } from "./ports.ts";

/**
 * Better Auth の組み立て(認証の境界)。Better Auth を import するのは、このファイルと app.ts だけ。
 *
 * 方針(ADR-0012):
 * - ユーザーの作成は、有効な招待(または初期管理者の招待)があるメールアドレスに限る。
 *   公開のサインアップ API は閉じ、さらに DB のフックで「招待の無いユーザー作成」を拒否する(どの経路から来ても止まる)
 * - organization プラグインは使わない。テナントへの所属は共通基盤が持つ
 * - メールは MailSender(DI)で送る
 */
export type AuthDeps = {
  /** Drizzle のインスタンス(PostgreSQL / SQLite / D1) */
  db: unknown;
  provider: "pg" | "sqlite";
  schema: Record<string, unknown>;
  /** PostgreSQL ではトランザクションを使う。SQLite(同期ドライバ)と D1 では使わない */
  transaction: boolean;
  store: PlatformStore;
  mail: MailSender;
  baseURL: string;
  secret: string;
  now?: () => number;
};

export function createAuth(deps: AuthDeps) {
  const now = deps.now ?? (() => Date.now());
  return betterAuth({
    baseURL: deps.baseURL,
    secret: deps.secret,
    trustedOrigins: [deps.baseURL],
    database: drizzleAdapter(deps.db as never, {
      provider: deps.provider,
      schema: deps.schema,
      transaction: deps.transaction,
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await deps.mail.send({
          to: user.email,
          subject: "パスワードの再設定",
          text: `次のリンクからパスワードを再設定してください。\n${url}`,
        });
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      // 失効したセッションがキャッシュで通らないよう、Cookie のキャッシュは使わない
      cookieCache: { enabled: false },
    },
    rateLimit: {
      // 開発・テスト環境では既定で無効になるため、明示的に有効にする
      enabled: true,
      storage: "database",
      window: 10,
      max: 100,
      customRules: { "/sign-in/email": { window: 10, max: 3 } },
    },
    advanced: {
      // Better Auth は NODE_ENV=test のとき Origin の照合を既定で無効にする。
      // テストと本番で同じ挙動にするため、明示的に有効にする(PoC-0002)
      disableOriginCheck: false,
      cookiePrefix: "kumibase",
      useSecureCookies: deps.baseURL.startsWith("https://"),
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
      database: { generateId: () => crypto.randomUUID() },
    },
    telemetry: { enabled: false },
    hooks: {
      // HTTP からの公開サインアップを閉じる(サーバー内からの auth.api.signUpEmail は通す)
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-up/email" && ctx.request) {
          throw new APIError("FORBIDDEN", { message: "Sign-up is by invitation only" });
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          // どの経路から来たユーザー作成も、有効な招待が無ければ拒否する
          before: async (user) => {
            if (!(await deps.store.hasPendingInvitation(user.email, now()))) {
              throw new APIError("FORBIDDEN", { message: "No valid invitation for this email" });
            }
            // 招待のリンクを受け取れたことで、メールアドレスの確認は済んでいる
            return { data: { ...user, emailVerified: true } };
          },
        },
      },
    },
    plugins: [twoFactor({ issuer: "kumibase" })],
  });
}

export type KumibaseAuth = ReturnType<typeof createAuth>;
