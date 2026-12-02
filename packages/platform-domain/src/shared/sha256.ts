/** W3C Web Crypto digest(SHA-256)。UTF-8文字列またはファイル等のバイト列を受ける。 */
export async function sha256Hex(input: string | ArrayBuffer): Promise<string> {
  const message = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const words = new DataView(await crypto.subtle.digest("SHA-256", message));
  let hexadecimal = "";
  for (let offset = 0; offset < words.byteLength; offset += 4) {
    hexadecimal += words.getUint32(offset, false).toString(16).padStart(8, "0");
  }
  return hexadecimal;
}
