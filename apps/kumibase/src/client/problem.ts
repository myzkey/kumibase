import type { ProblemDetails as Problem } from "../api/generated/models.ts";
/** RFC 9457 の受信側は、未知の拡張と型の違うメンバーを無視する。 */
export type ReceivedProblem = Partial<Problem> & { type: string };
function uri(value: unknown, baseUrl: string): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    return new URL(value, baseUrl).href;
  } catch {
    return undefined;
  }
}
export function readProblem(value: unknown, baseUrl: string): ReceivedProblem | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const type = uri("type" in value ? value.type : undefined, baseUrl) ?? "about:blank";
  const instance = uri("instance" in value ? value.instance : undefined, baseUrl);
  return {
    type,
    ...("title" in value && typeof value.title === "string" ? { title: value.title } : {}),
    ...("detail" in value && typeof value.detail === "string" ? { detail: value.detail } : {}),
    ...(instance ? { instance } : {}),
    ...("status" in value &&
    typeof value.status === "number" &&
    Number.isInteger(value.status) &&
    value.status >= 400 &&
    value.status <= 599
      ? { status: value.status }
      : {}),
    ...("code" in value && typeof value.code === "string" ? { code: value.code } : {}),
  };
}
/** type を主識別子にする。code 拡張の食い違いや別の origin の似た URI では分類を変えない。 */
export function identifyProblem(problem: ReceivedProblem, baseUrl: string, status: number): string {
  const type = new URL(problem.type, baseUrl),
    base = new URL(baseUrl),
    match = type.pathname.match(/^\/api\/problems\/([A-Za-z][A-Za-z0-9_]{0,127})$/);
  return type.origin === base.origin && !type.search && !type.hash && match ? match[1]! : `http_${status}`;
}
