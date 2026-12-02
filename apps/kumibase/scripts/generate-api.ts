import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { generate } from "orval";

import { openapiDocument } from "../src/api/openapi.ts";
import { orvalConfig } from "./orval.config.ts";

const apiDirectory = fileURLToPath(new URL("../src/client/shared/api/", import.meta.url));
const generated = join(apiDirectory, "generated");
const staging = await mkdtemp(join(apiDirectory, ".orval-"));
const check = process.argv.includes("--check");
const spec = JSON.stringify(openapiDocument(), null, 2) + "\n";
let stale = false;
async function artifact(target: string, contents: string): Promise<void> {
  if (!check) {
    await writeFile(target, contents);
    return;
  }
  const actual = await readFile(target, "utf8").catch(() => undefined);
  if (actual !== contents) {
    console.error(`API の生成物が古いか未生成: ${target}`);
    stale = true;
  }
}
try {
  await writeFile(join(staging, "openapi.json"), spec);
  await generate(orvalConfig(staging));
  if (!check) await mkdir(generated, { recursive: true });
  const files = (await readdir(staging)).filter((file) => file.endsWith(".ts"));
  await artifact(fileURLToPath(new URL("../../../docs/api/openapi.json", import.meta.url)), spec);
  for (const file of files) await artifact(join(generated, file), await readFile(join(staging, file), "utf8"));
  // 名前変更・削除された操作やモデルの生成物も残さない。
  for (const file of await readdir(generated).catch(() => [])) {
    if (files.includes(file)) continue;
    if (check) {
      console.error(`不要な API 生成物: ${join(generated, file)}`);
      stale = true;
    } else await rm(join(generated, file), { recursive: true });
  }
} finally {
  await rm(staging, { recursive: true, force: true });
}
if (stale) process.exitCode = 1;
