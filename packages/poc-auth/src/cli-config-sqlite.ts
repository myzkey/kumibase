import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { twoFactor } from "better-auth/plugins";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";

// スキーマ生成(npx auth generate)専用の設定。実行時の設定は src/auth.ts
export const auth = betterAuth({
  database: drizzleAdapter(drizzle(new Database(":memory:")), { provider: "sqlite" }),
  emailAndPassword: { enabled: true },
  rateLimit: { storage: "database" },
  plugins: [twoFactor()],
});
