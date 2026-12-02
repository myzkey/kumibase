import { createHash } from "node:crypto";

import { SetupToken, TokenHash, sha256Hex } from "@kumibase/platform-domain";
import { describe, expect, it } from "vitest";

import { tokenHashVerifier } from "./token-verifier.ts";

describe("一次API仕様に基づくハッシュと秘密値の比較", () => {
  // FIPS 180-4 SHA-256の既知値。実装から期待値を生成しない。
  it.each([
    ["", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
    ["abc", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
  ])("既知のSHA-256ベクトル %j", async (text, expected) => {
    expect(await sha256Hex(text)).toBe(expected);
    expect(await sha256Hex(new TextEncoder().encode(text).buffer)).toBe(expected);
  });
  it("日本語・ゼロバイト・大きなファイルをNodeの独立したdigestと照合する", async () => {
    for (const value of ["勤怠管理\u0000\u{1f310}", "0123456789".repeat(10000)])
      expect(await sha256Hex(value)).toBe(createHash("sha256").update(value, "utf8").digest("hex"));
  });
  it("64桁の全ての位置の相違を拒否し、同じハッシュだけを受け入れる", () => {
    const expected = TokenHash.of("a".repeat(64));
    expect(tokenHashVerifier.matches(expected, TokenHash.of(expected.value))).toBe(true);
    for (let position = 0; position < 64; position++) {
      const changed = expected.value.slice(0, position) + "b" + expected.value.slice(position + 1);
      expect(tokenHashVerifier.matches(expected, TokenHash.of(changed)), String(position)).toBe(false);
    }
  });
  it("トークンはUTF-8のSHA-256を維持し、保存値を変えない", async () => {
    const token = SetupToken.of("primary-spec-token");
    const digest = await TokenHash.digest(token);
    expect(digest.value).toBe(createHash("sha256").update(token.value).digest("hex"));
    expect(tokenHashVerifier.matches(digest, await TokenHash.digest(SetupToken.of("wrong-primary-spec-token")))).toBe(
      false,
    );
  });
});
