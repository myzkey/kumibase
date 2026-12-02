import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * 画面(SPA)と Workers の入口を1つのプロジェクトとしてビルドする(ADR-0015)。
 * 出力: dist/client(静的アセット)と dist/kumibase(Worker と、配備用の wrangler の設定)。
 */
export default defineConfig({
  plugins: [react(), cloudflare()],
});
