import { execFile } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { d1Executor } from "@kumibase/db-sqlite/d1";
import * as sqliteSchema from "@kumibase/db-sqlite/schema";
import { drizzle } from "drizzle-orm/d1";
import { getPlatformProxy } from "wrangler";
import { z } from "zod";

import { compose } from "../src/server/compose.ts";
import type { WorkerEnv } from "../src/worker-types.ts";
import { seedConfigPath, seedStatePath } from "./local-seed/paths.ts";
import { SEED_ACCOUNTS, SEED_PASSWORD, SEED_URL, seedLocalData } from "./local-seed/seed-data.ts";

const appDirectory = fileURLToPath(new URL("../", import.meta.url));
const progressSchema = z.object({ invitations: z.record(z.string(), z.string()) });

async function main() {
  if (process.argv.length !== 2) throw new Error("引数は不要です。ローカル専用D1だけに投入します: pnpm seed:local");
  await mkdir(seedStatePath, { recursive: true });
  await promisify(execFile)(
    process.execPath,
    [
      fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url)),
      "d1",
      "migrations",
      "apply",
      "DB",
      "--local",
      "--config",
      seedConfigPath,
      "--persist-to",
      seedStatePath,
    ],
    { cwd: appDirectory, env: { ...process.env, CI: "true", WRANGLER_SEND_METRICS: "false" } },
  );
  const platform = await getPlatformProxy<WorkerEnv>({
    configPath: seedConfigPath,
    persist: { path: join(seedStatePath, "v3") },
    envFiles: [],
    remoteBindings: false,
  });
  const tasks: Promise<unknown>[] = [];
  const settle = async () => {
    while (tasks.length) await tasks.shift();
  };
  try {
    const env = platform.env;
    if (!env.BETTER_AUTH_SECRET || !env.KUMIBASE_SETUP_TOKEN) throw new Error("local_seed_config_missing");
    const app = await compose({
      executor: d1Executor(env.DB),
      auth: { db: drizzle(env.DB), provider: "sqlite", schema: sqliteSchema, transaction: false },
      baseUrl: SEED_URL,
      secret: env.BETTER_AUTH_SECRET,
      personnelKey: env.KUMIBASE_PERSONNEL_KEY,
      setupToken: env.KUMIBASE_SETUP_TOKEN,
      tenancy: "single",
      mail: { send: async () => {} },
      ipAddressHeaders: ["x-local-seed-client"],
      background: (task) => {
        tasks.push(task());
      },
      version: "0.0.1",
    });
    const progressPath = join(seedStatePath, "seed-progress.json");
    const progress = await readFile(progressPath, "utf8")
      .then((text) => progressSchema.parse(JSON.parse(text)))
      .catch((error: unknown) => {
        if (error && typeof error === "object" && "code" in error && error.code === "ENOENT")
          return { invitations: {} };
        throw error;
      });
    const result = await seedLocalData({
      dispatch: async (request) => {
        const response = await app.http.fetch(request);
        await settle();
        return response;
      },
      setupToken: env.KUMIBASE_SETUP_TOKEN,
      progress,
      saveProgress: async () => {
        await writeFile(progressPath + ".tmp", JSON.stringify(progress) + "\n", { mode: 0o600 });
        await rename(progressPath + ".tmp", progressPath);
      },
      today: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(new Date()),
    });
    console.log(`ローカルSeeder完了: ${result.company}`);
    console.log(`保存先: ${seedStatePath}`);
    console.log(`起動: pnpm dev:seed → ${SEED_URL}/login`);
    for (const account of SEED_ACCOUNTS) console.log(`${account.role}: ${account.email}`);
    console.log(`共通パスワード（ローカルサンプル専用）: ${SEED_PASSWORD}`);
  } finally {
    try {
      await settle();
    } finally {
      await platform.dispose();
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "local_seed_failed");
  process.exitCode = 1;
});
