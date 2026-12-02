/** 列ごとの暗号化。鍵は composition root から注入し、DB に保存しない。 */
export interface PersonnelCipher {
  encrypt(value: string, context: string): Promise<string>;
  decrypt(value: string, context: string): Promise<string>;
}

const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const decode = (value: string) =>
  Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/** AES-256-GCM。毎回新しい96bit IV。AAD でテナント・従業員・列に結びつけ、暗号文の移植も拒否する。 */
export async function createPersonnelCipher(rawKey: Uint8Array): Promise<PersonnelCipher> {
  if (rawKey.length !== 32) throw new Error("personnel encryption requires a 32-byte key");
  const key = await crypto.subtle.importKey("raw", new Uint8Array(rawKey), "AES-GCM", false, ["encrypt", "decrypt"]);
  const encoder = new TextEncoder();
  return {
    async encrypt(value, context) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encrypted = new Uint8Array(
        await crypto.subtle.encrypt(
          { name: "AES-GCM", iv, additionalData: encoder.encode(context) },
          key,
          encoder.encode(value),
        ),
      );
      return `v1.${encode(new Uint8Array([...iv, ...encrypted]))}`;
    },
    async decrypt(value, context) {
      if (!/^v1\.[A-Za-z0-9_-]+$/.test(value)) throw new Error("invalid personnel ciphertext");
      const bytes = decode(value.slice(3));
      if (bytes.length < 29) throw new Error("invalid personnel ciphertext");
      const plaintext = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: encoder.encode(context) },
        key,
        bytes.slice(12),
      );
      return new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
    },
  };
}
