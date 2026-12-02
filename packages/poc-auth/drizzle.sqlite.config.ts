import { defineConfig } from "drizzle-kit";

// Better Auth の CLI が生成した表と、共通基盤の表を1つのマイグレーションの系列にまとめる
export default defineConfig({
  dialect: "sqlite",
  schema: ["./src/schema-sqlite.ts", "./src/platform-sqlite.ts"],
  out: "./migrations/sqlite",
});
