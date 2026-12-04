import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { seedConfigPath, seedStatePath } from "./scripts/local-seed/paths.ts";

/**
 * 画面(SPA)と Workers の入口を1つのプロジェクトとしてビルドする(ADR-0015)。
 * 出力: dist/client(静的アセット)と dist/kumibase(Worker と、配備用の wrangler の設定)。
 */
export default defineConfig(({ mode, command }) => {
  const seed = mode === "seed";
  if (seed && command !== "serve") throw new Error("The seed profile is for local development only.");
  return {
    plugins: [
      react(),
      cloudflare(
        seed
          ? {
              configPath: seedConfigPath,
              persistState: { path: seedStatePath },
              remoteBindings: false,
              inspectorPort: false,
            }
          : {},
      ),
    ],
    ...(seed ? { server: { host: "127.0.0.1", port: 18793, strictPort: true } } : {}),
  };
});
