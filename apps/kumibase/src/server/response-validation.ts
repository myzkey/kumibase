import type { z } from "@hono/zod-openapi";
import type { MiddlewareHandler } from "hono";

import { problem } from "./problem.ts";
import { findRouteContract } from "./route-contract.ts";
/** 成功応答・エラー応答を検証し、契約違反の本文を返す前に止める。ログに利用者のデータを含めない。 */
export function validateResponses(baseUrl: string): MiddlewareHandler {
  return async (c, next) => {
    await next();
    const contract = findRouteContract(c.req.method, c.req.path);
    if (!contract) return;
    const response = Object.entries(contract.responses).find(([status]) => Number(status) === c.res.status)?.[1];
    let valid = false;
    try {
      const mediaType = c.res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
      const representations: Record<string, { schema: z.ZodType }> = response?.content ?? {};
      const content = Object.entries(representations).find(([key]) => key === mediaType)?.[1];
      const payload: unknown = mediaType === "text/html" ? await c.res.clone().text() : await c.res.clone().json();
      valid = content?.schema.safeParse(payload).success ?? false;
      if (valid && mediaType === "application/problem+json")
        valid =
          typeof payload === "object" && payload !== null && "status" in payload && payload.status === c.res.status;
    } catch {
      /* 読めない本文も契約違反として扱う */
    }
    if (!valid) {
      console.error(`[kumibase] response contract mismatch: ${contract.operationId}`);
      c.res = problem(c, baseUrl, 500, "internal_error");
    }
  };
}
