import { createPersonnelCipher } from "@kumibase/db-sql";

/** 32バイトの base64url(パディングなし)。永続化の鍵に一時生成や認証用の鍵の流用をしない。 */
export async function personnelCipherFromConfig(value: string | undefined) {
  if (value === undefined) return undefined;
  if (!/^[A-Za-z0-9_-]{43}$/.test(value))
    throw new Error("KUMIBASE_PERSONNEL_KEY must be a canonical base64url-encoded 32-byte key");
  const bytes = Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
  const canonical = btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  if (bytes.length !== 32 || canonical !== value)
    throw new Error("KUMIBASE_PERSONNEL_KEY must be a canonical base64url-encoded 32-byte key");
  return createPersonnelCipher(bytes);
}
