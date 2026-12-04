import { fileURLToPath } from "node:url";

export const seedConfigPath = fileURLToPath(new URL("./wrangler.jsonc", import.meta.url));
export const seedStatePath = fileURLToPath(new URL("../../.wrangler/local-seed", import.meta.url));
