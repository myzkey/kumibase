import type { z } from "@hono/zod-openapi";
import type { MiddlewareHandler } from "hono";

import { error as problemSchema } from "../api/schemas.ts";
import { requestLanguage } from "../i18n/locale.ts";
import { describeProblem, problem } from "./problem.ts";
import { findRouteContract } from "./route-contract.ts";
import type { RuntimeDiagnosticReporter } from "./runtime-diagnostic.ts";
/** 成功応答・エラー応答を検証し、契約違反の本文を返す前に止める。ログに利用者のデータを含めない。 */
export function validateResponses(baseUrl: string, diagnostic: RuntimeDiagnosticReporter): MiddlewareHandler {
  return async (c, next) => {
    await next();
    const contract = findRouteContract(c.req.method, c.req.path);
    const isError = c.res.status >= 400;
    const apiPath = c.req.path === "/api" || c.req.path.startsWith("/api/");
    if (!contract && (!isError || !apiPath)) return;
    const response = Object.entries(contract?.responses ?? {}).find(([status]) => Number(status) === c.res.status)?.[1];
    let valid = false;
    try {
      const mediaType = c.res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
      const representations: Record<string, { schema: z.ZodType }> = response?.content ?? {};
      const content = Object.entries(representations).find(([key]) => key === mediaType)?.[1];
      const payload: unknown = mediaType === "text/html" ? await c.res.clone().text() : await c.res.clone().json();
      valid = !contract || (content?.schema.safeParse(payload).success ?? false);
      if (isError || mediaType === "application/problem+json") {
        const parsed = problemSchema.safeParse(payload);
        const language = requestLanguage(c.req.header("accept-language") ?? null);
        const vary = (c.res.headers.get("vary") ?? "")
          .toLowerCase()
          .split(",")
          .map((token) => token.trim());
        valid =
          valid &&
          mediaType === "application/problem+json" &&
          parsed.success &&
          parsed.data.status === c.res.status &&
          c.res.headers.get("content-language") === language &&
          vary.includes("accept-language");
        if (valid && parsed.success) {
          const expected = describeProblem(baseUrl, parsed.data.code, language);
          valid =
            parsed.data.type === expected.type &&
            parsed.data.title === expected.title &&
            parsed.data.detail === expected.detail;
        }
      }
    } catch {
      /* 読めない本文も契約違反として扱う */
    }
    if (!valid) {
      c.res = problem(c, baseUrl, 500, "internal_error");
      const body: { instance: string } = await c.res.clone().json();
      diagnostic({ event: "response_contract_mismatch", level: "error", correlationId: body.instance });
    }
  };
}
