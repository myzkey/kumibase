// Node の入口(単一コンテナ・Compose)を1つのファイルにまとめる(ADR-0015)。
// ネイティブのドライバ(better-sqlite3・pg)はまとめず、node_modules から読む。マイグレーションは dist/migrations に同梱する。
import { cpSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
await build({
  entryPoints: { server: join(root, "src", "entry-node.ts"), maintenance: join(root, "src", "maintenance-node.ts") },
  outdir: join(root, "dist", "node"),
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node26",
  external: ["better-sqlite3", "pg", "pg-native"],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: "warning",
});
cpSync(join(root, "..", "..", "packages", "db-sqlite", "migrations"), join(root, "dist", "migrations", "sqlite"), {
  recursive: true,
});
cpSync(join(root, "..", "..", "packages", "db-postgres", "migrations"), join(root, "dist", "migrations", "pg"), {
  recursive: true,
});
console.log("built dist/node/server.mjs");
