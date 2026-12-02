import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // 実PostgreSQL/Miniflareを複数起動する契約試験のプロセス競合を抑える。
    maxWorkers: 4,
    include: ["packages/*/src/**/*.test.ts", "apps/*/src/**/*.test.ts", "tools/test/**/*.test.ts"],
    exclude: ["**/node_modules/**", "references/**"],
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.ts", "apps/kumibase/src/**/*.ts", "apps/kumibase/src/**/*.tsx"],
      exclude: [
        "**/*.test.ts",
        "**/testing/**",
        "**/poc-*/**",
        "**/api/generated/**",
        "**/worker-configuration.d.ts",
        "**/test-setup.ts",
      ],
      reporter: ["text-summary", "html", "json", "json-summary"],
    },
  },
});
