import { describe, expect, it } from "vitest";

import { immutableCopy, requireInteger, requireText, requireUuid, RuleViolation } from "./index.ts";

describe("業務境界の入力検証", () => {
  it("数値は境界を含む安全な整数だけ受け付ける", () => {
    expect(requireInteger(0, "seconds", 0, 86400)).toBe(0);
    expect(requireInteger(86400, "seconds", 0, 86400)).toBe(86400);
    for (const value of [-1, 86401, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
      expect(() => requireInteger(value, "seconds", 0, 86400)).toThrow(RuleViolation);
  });

  it("Unicodeをコードポイントで数え、入力値を勝手に正規化しない", () => {
    const text = "社員\u{1f33f}";
    expect(requireText(text, "name", 3, 3)).toBe(text);
    expect(() => requireText(text, "name", 1, 2)).toThrow(RuleViolation);
    expect(requireText("か\u3099", "name", 2, 2)).toBe("か\u3099");
    expect(() => requireText("", "name", 1, 100)).toThrow(RuleViolation);
  });

  it("一般テキストの改行・タブは保持し、その他の制御文字を拒否する", () => {
    expect(requireText("根拠\n資料\t確認\r\n", "note", 1, 100)).toBe("根拠\n資料\t確認\r\n");
    for (const point of [
      ...Array.from({ length: 32 }, (_, index) => index).filter((p) => ![9, 10, 13].includes(p)),
      127,
    ])
      expect(() => requireText(`前${String.fromCharCode(point)}後`, "note", 1, 100)).toThrow(RuleViolation);
  });

  it("IDは正規の小文字UUID形式を要求し、SQLの断片や省略形を受け付けない", () => {
    const id = "a1234567-1234-4567-89ab-123456789abc";
    expect(requireUuid(id, "employee_id")).toBe(id);
    for (const value of [id.toUpperCase(), id.replaceAll("-", ""), "' OR 1=1 --", "", ` ${id}`])
      expect(() => requireUuid(value, "employee_id")).toThrow(RuleViolation);
  });

  it("エラーには入力値を混ぜず、機械判定用のcodeとfieldだけを持たせる", () => {
    let failure: unknown;
    try {
      requireText("秘密の社員情報", "name", 1, 2);
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(RuleViolation);
    expect(failure).toMatchObject({ code: "invalid_text", field: "name", message: "invalid_text" });
    expect(String(failure)).not.toContain("秘密の社員情報");
  });

  it("共有参照を含む記録も、原本から分離して深く凍結する", () => {
    const child = { values: [1, 2] };
    const source = { first: child, second: child };
    const copy = immutableCopy(source);
    child.values.push(3);
    expect(copy.first).toBe(copy.second);
    expect(copy.first.values).toEqual([1, 2]);
    expect(() => copy.first.values.push(4)).toThrow(TypeError);
    expect(() => immutableCopy({ calendar: new Date() })).toThrow(RuleViolation);
    expect(() => immutableCopy({ values: new Set([1]) })).toThrow(RuleViolation);
  });
});
