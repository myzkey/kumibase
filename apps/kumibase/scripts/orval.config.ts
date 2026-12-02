import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Options } from "orval";

/** 一時出力も generated と同じ階層に置き、相対 import を再現可能にする。 */
export function orvalConfig(directory: string): Options {
  return {
    input: { target: join(directory, "openapi.json") },
    output: {
      target: join(directory, "client.ts"),
      schemas: { path: join(directory, "models.ts"), type: "typescript", mode: "single" },
      client: "fetch",
      mode: "single",
      headers: true,
      urlEncodeParameters: true,
      override: {
        useTypeOverInterfaces: true,
        fetch: { includeHttpResponseReturnType: false },
        mutator: {
          path: fileURLToPath(new URL("../src/client/shared/api/api.ts", import.meta.url)),
          name: "customFetch",
        },
      },
    },
  };
}
