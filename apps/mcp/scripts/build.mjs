import { chmod } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
await build({
  entryPoints: [fileURLToPath(new URL("../src/main.ts", import.meta.url))],
  outfile: fileURLToPath(new URL("../dist/main.mjs", import.meta.url)),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  external: ["@modelcontextprotocol/server", "@modelcontextprotocol/server/*", "zod", "zod/*"],
  banner: { js: "#!/usr/bin/env node" },
  logLevel: "warning",
});

await chmod(fileURLToPath(new URL("../dist/main.mjs", import.meta.url)), 0o755);
