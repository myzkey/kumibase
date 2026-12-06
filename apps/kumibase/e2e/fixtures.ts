import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { test as base, expect } from "@playwright/test";
export const SETUP_TOKEN = "browser-test-setup-token-0123456789";
export const PASSWORD = "browser-test-password-123456";
export const test = base.extend<{ appURL: string }>({
  // oxlint-disable-next-line no-empty-pattern -- Playwright は依存する fixture を分割代入で解析する
  appURL: async ({}, use, testInfo) => {
    const dir = await mkdtemp(join(tmpdir(), "kumibase-browser-")),
      port = 18380 + testInfo.workerIndex,
      url = `http://localhost:${port}`;
    const server = spawn(process.execPath, ["dist/node/server.mjs"], {
      env: {
        ...process.env,
        NODE_ENV: "production",
        PORT: String(port),
        DATABASE_URL: `file:${join(dir, "test.db")}`,
        KUMIBASE_BASE_URL: url,
        KUMIBASE_SETUP_TOKEN: SETUP_TOKEN,
        BETTER_AUTH_SECRET: "browser-test-secret-browser-test-secret-0123",
        KUMIBASE_PERSONNEL_KEY: "A".repeat(43),
        KUMIBASE_WEBHOOK_HOSTS: "hooks.example.test",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let logs = "";
    server.stdout.on("data", (chunk) => {
      logs += String(chunk);
    });
    server.stderr.on("data", (chunk) => {
      logs += String(chunk);
    });
    try {
      await expect
        .poll(
          async () => {
            if (server.exitCode !== null) throw new Error(logs);
            try {
              return (await fetch(`${url}/api/health`)).status;
            } catch {
              return 0;
            }
          },
          { timeout: 15_000 },
        )
        .toBe(200);
      await use(url);
    } finally {
      const exited = new Promise<void>((resolve) => {
        if (server.exitCode !== null) resolve();
        else server.once("exit", () => resolve());
      });
      server.kill("SIGTERM");
      await exited;
      await rm(dir, { recursive: true, force: true });
    }
  },
  baseURL: async ({ appURL }, use) => {
    await use(appURL);
  },
});
export { expect };
