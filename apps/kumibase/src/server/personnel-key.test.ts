import { expect, it } from "vitest";

import { personnelCipherFromConfig } from "./personnel-key.ts";

it("未設定なら無効、設定された鍵は正規形の32バイトだけを許す", async () => {
  expect(await personnelCipherFromConfig(undefined)).toBeUndefined();
  for (const value of ["", "secret", "A".repeat(42), "A".repeat(44), "A".repeat(42) + "B"])
    await expect(personnelCipherFromConfig(value)).rejects.toThrow(/KUMIBASE_PERSONNEL_KEY must be/);
  const first = (await personnelCipherFromConfig("A".repeat(43)))!,
    second = (await personnelCipherFromConfig("A".repeat(43)))!;
  const encrypted = await first.encrypt("東京都", "tenant:employee:address");
  expect(await second.decrypt(encrypted, "tenant:employee:address")).toBe("東京都");
  await expect(second.decrypt(encrypted, "other:employee:address")).rejects.toThrow(
    /operation|decrypt|cipher|authenticate/i,
  );
});
