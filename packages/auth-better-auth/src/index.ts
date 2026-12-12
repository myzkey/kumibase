import type { AuthenticatedUser, AuthGateway, MailSender } from "@kumibase/platform-application";
import { ConflictError, ValidationError } from "@kumibase/platform-domain";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { twoFactor } from "better-auth/plugins";

/**
 * 認証の境界(ADR-0012)。Better Auth を import するのはこのパッケージだけ。
 * 外には、共通基盤のポート(AuthGateway)と、HTTP の入口が使う最小の機能だけを出す。
 */
export type BetterAuthDeps = {
  /** Drizzle のインスタンス(PostgreSQL / SQLite / D1) */
  db: object;
  provider: "pg" | "sqlite";
  schema: Record<string, unknown>;
  /** PostgreSQL ではトランザクションを使う。SQLite(同期のドライバ)と D1 では使わない */
  transaction: boolean;
  baseUrl: string;
  secret: string;
  mail: MailSender;
  /** ユーザーの作成を許すか(有効な招待があるか)。共通基盤が判定する */
  allowsUserCreation: (email: string) => Promise<boolean>;
  /** 利用者の IP アドレスを取るヘッダ(Workers は cf-connecting-ip、リバースプロキシの後ろなら x-forwarded-for) */
  ipAddressHeaders: string[];
  /** 応答の後に走らせる処理(Workers では waitUntil) */
  backgroundTask?: (promise: Promise<unknown>) => void;
  diagnostic?: (level: "warn" | "error") => void;
};

export type KumibaseAuth = {
  /** /api/auth/* の HTTP ハンドラ */
  handler(request: Request): Promise<Response>;
  /** セッションからユーザーを決める。ログインしていなければ null */
  authenticate(headers: Headers): Promise<AuthenticatedUser | null>;
  /** パスワードでログインし、セッションの Cookie を返す(招待の受諾の直後にログインさせるため) */
  signInWithPassword(input: { email: string; password: string; headers: Headers }): Promise<Headers>;
  gateway: AuthGateway;
};

export function createBetterAuth(deps: BetterAuthDeps): KumibaseAuth {
  const auth = betterAuth({
    ...(deps.diagnostic
      ? {
          logger: {
            level: "warn" as const,
            log: (level: string) => {
              if (level === "warn" || level === "error") deps.diagnostic!(level);
            },
          },
        }
      : {}),
    baseURL: deps.baseUrl,
    secret: deps.secret,
    trustedOrigins: [new URL(deps.baseUrl).origin],
    database: drizzleAdapter(deps.db, { provider: deps.provider, schema: deps.schema, transaction: deps.transaction }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        // 本文に利用者の入力を入れない。送信の完了を待たない(応答時間からユーザーの有無を推測させない)
        const sending = deps.mail.send({
          to: user.email,
          subject: "パスワードの再設定",
          text: `次のリンクからパスワードを再設定してください(1時間有効)。\n${url}`,
        });
        if (deps.backgroundTask) deps.backgroundTask(sending);
        else void sending.catch(() => undefined);
      },
      resetPasswordTokenExpiresIn: 3600,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      // 失効したセッションがキャッシュの期間だけ通らないよう、Cookie のキャッシュは使わない
      cookieCache: { enabled: false },
    },
    rateLimit: {
      // 開発・テスト環境では既定で無効になるため、明示的に有効にする(PoC-0002)
      enabled: true,
      storage: "database",
      window: 10,
      max: 100,
      customRules: { "/sign-in/email": { window: 10, max: 5 }, "/request-password-reset": { window: 60, max: 3 } },
    },
    advanced: {
      // Better Auth は NODE_ENV=test のとき Origin の照合を既定で無効にする。テストと本番で同じ挙動にする(PoC-0002)
      disableOriginCheck: false,
      cookiePrefix: "kumibase",
      useSecureCookies: deps.baseUrl.startsWith("https://"),
      ipAddress: { ipAddressHeaders: deps.ipAddressHeaders },
      database: { generateId: () => crypto.randomUUID() },
      ...(deps.backgroundTask ? { backgroundTasks: { handler: deps.backgroundTask } } : {}),
    },
    telemetry: { enabled: false },
    hooks: {
      // HTTP からの公開サインアップを閉じる(招待の受諾はサーバーの中から auth.api.signUpEmail を呼ぶ)
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/request-password-reset" && deps.mail.configured === false)
          throw new APIError("BAD_REQUEST", {
            code: "mail_not_configured",
            message: "Password reset mail is not configured",
          });
        if (ctx.path === "/sign-up/email" && ctx.request)
          throw new APIError("FORBIDDEN", { message: "Sign-up is by invitation only" });
      }),
    },
    databaseHooks: {
      user: {
        create: {
          // どの経路から来たユーザー作成も、有効な招待が無ければ拒否する(最後の砦)
          before: async (user) => {
            if (!(await deps.allowsUserCreation(user.email)))
              throw new APIError("FORBIDDEN", { message: "No valid invitation for this email" });
            // 招待のリンクを受け取れたことで、メールアドレスの確認は済んでいる
            return { data: { ...user, emailVerified: true } };
          },
        },
      },
    },
    plugins: [twoFactor({ issuer: "kumibase" })],
  });

  return {
    handler: (request) => auth.handler(request),

    async authenticate(headers) {
      const session = await auth.api.getSession({ headers });
      return session ? { userId: session.user.id, email: session.user.email } : null;
    },

    async signInWithPassword({ email, password, headers }) {
      const res = await auth.api.signInEmail({ body: { email, password }, headers, returnHeaders: true });
      return res.headers;
    },

    gateway: {
      async lookupUser(userId) {
        const user = await (await auth.$context).internalAdapter.findUserById(userId);
        return user ? { name: user.name, email: user.email } : null;
      },
      async createPasswordUser({ email, name, password }) {
        try {
          const res = await auth.api.signUpEmail({ body: { email, name, password } });
          return { userId: res.user.id };
        } catch (e) {
          if (e instanceof APIError) {
            const code = typeof e.body?.code === "string" ? e.body.code : "";
            if (/USER_ALREADY_EXISTS/.test(code)) throw new ConflictError("account_exists");
            if (/PASSWORD_TOO_SHORT|PASSWORD_TOO_LONG/.test(code)) throw new ValidationError("weak_password");
          }
          throw e;
        }
      },
    },
  };
}
