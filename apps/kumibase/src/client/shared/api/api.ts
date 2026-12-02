import { problemMessagesEn } from "../../../api/problem-messages-en.ts";
import { isProblemCode, problemMessages as messages } from "../../../api/problem-messages.ts";
import { currentLanguage, t } from "../i18n/index.ts";
import { identifyProblem, readProblem, type ReceivedProblem } from "./problem.ts";
/** セッションは Cookie、会社はリクエストごとに固定する。 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly problem: ReceivedProblem | null = null,
  ) {
    super(code);
  }
}
export type ApiOptions = RequestInit & { tenantId?: string | null };
export function selectedTenant(): string | null {
  try {
    return localStorage.getItem("kumibase.tenant");
  } catch {
    return null;
  }
}
export function selectTenant(id: string): void {
  try {
    localStorage.setItem("kumibase.tenant", id);
  } catch {
    /* The active workspace still fixes its tenant per request. */
  }
}
/** Orval の関数の末尾に通信オプションを渡す。会社を固定した呼び出しにも同じ型を使う。 */
export type ApiFunction<Args extends unknown[], Result> = (...args: [...Args, ApiOptions?]) => Promise<Result>;
// 省略可能なヘッダも undefined で位置を確保し、通信オプションがヘッダに入るのを防ぐ。
export type ApiArgs<Args extends unknown[]> = [...Args] & { length: Required<Args>["length"] };
export function api<Args extends unknown[], Result>(
  operation: ApiFunction<Args, Result>,
  args: NoInfer<ApiArgs<Args>>,
  options: ApiOptions = {},
): Promise<Result> {
  const parameters: [...Args] = args;
  return operation(...parameters, options);
}
// Better Auth が所有する API の境界。応答 DTO を業務 API の型として公開しない。
type AuthInput = { signIn: { email: string; password: string }; signOut: Record<string, never> };
export async function authApi<K extends keyof AuthInput>(operation: K, body: AuthInput[K]): Promise<void> {
  await customFetch(operation === "signIn" ? "/api/auth/sign-in/email" : "/api/auth/sign-out", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
    tenantId: null,
  });
}
/** Orval の fetch mutator。成功 DTO の型付けは、この JSON の受信境界だけで行う。 */
export async function customFetch<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const { tenantId, ...init } = options;
  const headers = new Headers(init.headers);
  headers.set("accept", "application/json, application/problem+json");
  headers.set("accept-language", currentLanguage());
  const tenant = tenantId === undefined ? selectedTenant() : tenantId;
  // 画面で固定した会社を、生成関数のヘッダや localStorage の後続変更より優先する。
  headers.delete("x-kumibase-tenant");
  if (tenant) headers.set("x-kumibase-tenant", tenant);
  const res = await fetch(path, { ...init, headers, credentials: "same-origin" });
  let parsed: unknown = null;
  try {
    const text = await res.text();
    parsed = text ? JSON.parse(text) : null;
  } catch {
    if (res.ok) throw new Error("invalid server response");
  }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/api/auth/")) dispatchEvent(new Event("kumibase:unauthenticated"));
    const mediaType = res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    const responseUrl = res.url || new URL(path, location.href).href;
    const problem = mediaType === "application/problem+json" ? readProblem(parsed, responseUrl) : null;
    const legacyCode =
      typeof parsed === "object" && parsed !== null && "code" in parsed && typeof parsed.code === "string"
        ? parsed.code
        : `http_${res.status}`;
    const code = problem ? identifyProblem(problem, responseUrl, res.status) : legacyCode;
    throw new ApiError(res.status, code, problem);
  }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 同じ Zod 契約から生成した DTO。サーバーは送信前に応答を検証する。
  return parsed as T;
}

export function messageOf(error: unknown): string {
  if (!(error instanceof ApiError)) return t("通信に失敗しました。時間をおいて再試行してください。");
  const localized = currentLanguage() === "en" ? problemMessagesEn : messages;
  if (isProblemCode(error.code)) return localized[error.code];
  if (error.code.endsWith("_too_long")) return t("入力が文字数の上限を超えています。");
  if (error.status === 403) return t("この操作の権限がありません。");
  if (error.status === 404) return t("対象が見つかりません。最新の情報を読み込んでください。");
  if (error.status === 400) return t("入力内容を確認してください。");
  return t("処理を完了できませんでした。時間をおいて再試行してください。");
}

export type RequestApi = typeof api;
