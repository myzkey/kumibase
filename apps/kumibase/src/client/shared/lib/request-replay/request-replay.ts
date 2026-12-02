type Pending = { hash: string; key: string };
const memory = new Map<string, Pending>();
/** 原文や個人情報をブラウザーへ保存せず、同じフォーム内容の再送に同じキーを使う。 */
export async function requestReplayKey(scope: string, payload: unknown): Promise<string> {
  const name = `kumibase.pending.${scope}`;
  const hash = [
    ...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(payload)))),
  ]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  let previous = memory.get(name);
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(name) ?? "null");
    if (
      raw &&
      typeof raw === "object" &&
      "hash" in raw &&
      typeof raw.hash === "string" &&
      "key" in raw &&
      typeof raw.key === "string"
    )
      previous = { hash: raw.hash, key: raw.key };
  } catch {
    /* 保存できないブラウザーでは画面内の再送を保持する。 */
  }
  if (previous?.hash === hash) return previous.key;
  const pending = { hash, key: crypto.randomUUID() };
  memory.set(name, pending);
  try {
    localStorage.setItem(name, JSON.stringify(pending));
  } catch {
    /* memory fallback */
  }
  return pending.key;
}
export function clearRequestReplayKey(scope: string) {
  const name = `kumibase.pending.${scope}`;
  memory.delete(name);
  try {
    localStorage.removeItem(name);
  } catch {
    /* memory fallback */
  }
}
