import type { z } from "@hono/zod-openapi";
import type { Context } from "hono";

import { problemMessagesEn } from "../api/problem-messages-en.ts";
import { isProblemCode, problemMessages } from "../api/problem-messages.ts";
import type { error } from "../api/schemas.ts";
import { requestLanguage, type Language } from "../i18n/locale.ts";

export type ProblemDetails = z.infer<typeof error>;
export type ProblemStatus = 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500;
const titles = {
  invalid_request: "入力形式が正しくありません",
  invalid_json: "JSON が正しくありません",
  unauthenticated: "認証が必要です",
  forbidden: "操作が許可されていません",
  forbidden_origin: "送信元が許可されていません",
  stale_version: "更新が競合しました",
  conflict: "操作が競合しました",
  payload_too_large: "送信内容が大きすぎます",
  internal_error: "処理を完了できません",
  route_not_found: "API が見つかりません",
  rate_limited: "操作回数が上限に達しました",
  INVALID_EMAIL_OR_PASSWORD: "ログインできません",
  authentication_error: "認証できません",
};
const titlesEn: Record<keyof typeof titles, string> = {
  invalid_request: "Invalid input",
  invalid_json: "Invalid JSON",
  unauthenticated: "Authentication required",
  forbidden: "Action not permitted",
  forbidden_origin: "Origin not permitted",
  stale_version: "Update conflict",
  conflict: "Operation conflict",
  payload_too_large: "Request too large",
  internal_error: "Unable to complete request",
  route_not_found: "API not found",
  rate_limited: "Too many requests",
  INVALID_EMAIL_OR_PASSWORD: "Sign-in failed",
  authentication_error: "Authentication failed",
};
const isTitleCode = (code: string): code is keyof typeof titles => Object.hasOwn(titles, code);
const problemHeaders = {
  "Content-Type": "application/problem+json",
  "Cache-Control": "no-store",
};
export function problemHeadersFor(language: Language) {
  return { ...problemHeaders, "Content-Language": language, Vary: "Accept-Language" };
}
export function describeProblem(baseUrl: string, code: string, language: Language) {
  const localizedTitles = language === "en" ? titlesEn : titles;
  const localizedMessages = language === "en" ? problemMessagesEn : problemMessages;
  return {
    type: new URL(`/api/problems/${encodeURIComponent(code)}`, new URL(baseUrl).origin).href,
    title:
      (isTitleCode(code) ? localizedTitles[code] : undefined) ??
      (language === "en" ? "Unable to process request" : "リクエストを処理できません"),
    detail:
      (isProblemCode(code) ? localizedMessages[code] : undefined) ??
      (code.endsWith("_too_long")
        ? language === "en"
          ? "The input exceeds the character limit."
          : "入力が文字数の上限を超えています。"
        : language === "en"
          ? "Check your input, permissions and the current state."
          : "入力内容・権限・現在の状態を確認してください。"),
    code,
  };
}
export function makeProblem(baseUrl: string, status: number, code: string, language: Language): ProblemDetails {
  return { ...describeProblem(baseUrl, code, language), status, instance: `urn:uuid:${crypto.randomUUID()}` };
}
export function problem<S extends ProblemStatus>(c: Context, baseUrl: string, status: S, code: string) {
  for (const header of ["content-length", "content-encoding", "etag"]) c.header(header, undefined);
  const language = requestLanguage(c.req.header("accept-language") ?? null);
  const vary = c.res.headers.get("vary");
  const headers = problemHeadersFor(language);
  if (
    vary &&
    !vary
      .toLowerCase()
      .split(",")
      .some((token) => token.trim() === "accept-language")
  )
    headers.Vary = `${vary}, Accept-Language`;
  else if (vary) headers.Vary = vary;
  // Hono merges the old response headers when c.res is replaced; update them before returning.
  for (const [name, value] of Object.entries(headers)) c.header(name, value);
  return c.json(makeProblem(baseUrl, status, code, language), status, headers);
}

/** 認証サービスのエラーも同じ形式へ。プロバイダの message・入力・スタックは公開しない。 */
export async function normalizeAuthError(response: Response, baseUrl: string, language: Language): Promise<Response> {
  if (response.status < 400) return response;
  let code =
    response.status === 429
      ? "rate_limited"
      : response.status >= 500
        ? "internal_error"
        : response.status === 404
          ? "route_not_found"
          : "authentication_error";
  try {
    const body: unknown = await response.clone().json();
    if (
      typeof body === "object" &&
      body !== null &&
      "code" in body &&
      typeof body.code === "string" &&
      Object.hasOwn(problemMessages, body.code) &&
      response.status < 500 &&
      response.status !== 429
    )
      code = body.code;
  } catch {
    /* 本文のないエラーも標準形式へ変換する */
  }
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(problemHeadersFor(language))) {
    if (key === "Vary") headers.append(key, value);
    else headers.set(key, value);
  }
  for (const key of ["content-length", "content-encoding", "etag"]) headers.delete(key);
  return new Response(JSON.stringify(makeProblem(baseUrl, response.status, code, language)), {
    status: response.status,
    headers,
  });
}
