import { copyFileSync, mkdirSync } from "node:fs";

const target = new URL("../docs/public/", import.meta.url);
mkdirSync(target, { recursive: true });
copyFileSync(new URL("../../../docs/api/openapi.json", import.meta.url), new URL("openapi.json", target));
