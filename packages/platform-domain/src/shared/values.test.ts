import { describe, expect, it } from "vitest";

import { ValidationError } from "./errors.ts";
import {
  AuditAction,
  AuditData,
  AuditRecordId,
  AuditSubject,
  CalendarDate,
  ChainSequence,
  characterCount,
  Duration,
  EmailAddress,
  EmployeeCode,
  EmployeeId,
  EnterpriseSize,
  InvitationKind,
  InvitationToken,
  LIMITS,
  MembershipKind,
  Password,
  PersonName,
  PersonNameKana,
  SetupToken,
  Sha256Hex,
  TenantId,
  TenantName,
  Timestamp,
  TokenHash,
  Version,
} from "./values.ts";

const repeat = (s: string, n: number) => s.repeat(n);

describe("値オブジェクト", () => {
  it("文字数はコードポイントで数える(絵文字・サロゲートペアの漢字も1文字)", () => {
    expect(characterCount("山田😀𠮷")).toBe(4);
    expect(PersonName.of(repeat("𠮷", LIMITS.personName.max)).value).toHaveLength(LIMITS.personName.max * 2);
    expect(() => PersonName.of(repeat("𠮷", LIMITS.personName.max + 1))).toThrow(ValidationError);
  });

  it("ID は UUID に限り、小文字に正規化する。種類の違う ID は等しくない", () => {
    const raw = "0190F2A1-0000-7000-8000-000000000001";
    expect(TenantId.of(raw).value).toBe(raw.toLowerCase());
    expect(() => TenantId.of("1")).toThrow(ValidationError);
    expect(TenantId.of(raw).equals(TenantId.of(raw.toLowerCase()))).toBe(true);
    expect(TenantId.of(raw).equals(EmployeeId.of(raw))).toBe(false);
  });

  it("メールアドレス: 全体 254 文字・@ の前 64 文字まで、小文字に正規化", () => {
    expect(EmailAddress.of("  Taro@Example.COM ").value).toBe("taro@example.com");
    const domain = "@example.com";
    expect(EmailAddress.of(`${repeat("a", 64)}${domain}`).value).toHaveLength(64 + domain.length);
    expect(() => EmailAddress.of(`${repeat("a", 65)}${domain}`)).toThrow(ValidationError);
    const longDomain = `@${repeat("d", 254 - 1 - 1 - 4)}.com`;
    expect(EmailAddress.of(`a${longDomain}`).value).toHaveLength(254);
    expect(() => EmailAddress.of(`ab${longDomain}`)).toThrow(ValidationError);
    for (const bad of [
      "",
      "taro",
      "taro@",
      "@example.com",
      "ta ro@example.com",
      "taro@example",
      "ta\u0000ro@example.com",
    ]) {
      expect(() => EmailAddress.of(bad), bad).toThrow(ValidationError);
    }
  });

  it("会社名・氏名・カナは 1〜100 文字。空白だけ・制御文字は拒否し、NFC に正規化する", () => {
    expect(TenantName.of(repeat("あ", 100)).value).toHaveLength(100);
    expect(() => TenantName.of(repeat("あ", 101))).toThrow(ValidationError);
    expect(PersonName.of(" 山田 太郎 ").value).toBe("山田 太郎");
    expect(PersonName.of("ガ").value).toBe("ガ");
    expect(() => PersonName.of("  ")).toThrow(ValidationError);
    expect(() => PersonName.of("山田\n太郎")).toThrow(ValidationError);
    expect(() => PersonName.of("山田\u0085太郎")).toThrow(ValidationError);
    expect(PersonNameKana.of("ヤマダ　タロウ").value).toBe("ヤマダ タロウ");
    expect(PersonNameKana.of(repeat("ア", 100)).value).toHaveLength(100);
    expect(() => PersonNameKana.of(repeat("ア", 101))).toThrow(ValidationError);
    expect(() => PersonNameKana.of("やまだ")).toThrow(ValidationError);
    expect(() => PersonNameKana.of("Yamada")).toThrow(ValidationError);
  });

  it("社員番号は英数字と . _ - の 1〜32 文字", () => {
    expect(EmployeeCode.of(" A-001 ").value).toBe("A-001");
    expect(EmployeeCode.of(repeat("9", 32)).value).toHaveLength(32);
    for (const bad of ["", "社員1", "a b", repeat("x", 33)])
      expect(() => EmployeeCode.of(bad), bad).toThrow(ValidationError);
  });

  it("暦日は実在する日付に限る", () => {
    expect(CalendarDate.of("2028-02-29").isAfter(CalendarDate.of("2028-02-28"))).toBe(true);
    expect(() => CalendarDate.of("2026-02-29")).toThrow(ValidationError);
    expect(() => CalendarDate.of("2026/04/01")).toThrow(ValidationError);
  });

  it("パスワードは 12〜128 文字。正規化せず、文字列にしても中身を出さない", () => {
    expect(Password.of(repeat("a", 12)).value).toHaveLength(12);
    expect(() => Password.of(repeat("a", 11))).toThrow(ValidationError);
    expect(Password.of(repeat("😀", 128)).value).toHaveLength(256);
    expect(() => Password.of(repeat("a", 129))).toThrow(ValidationError);
    expect(Password.of(" ガ ".repeat(5)).value).toBe(" ガ ".repeat(5));
    const p = Password.of("correct horse battery staple");
    expect(String(p)).toBe("[Password]");
    expect(JSON.stringify({ p })).toBe('{"p":"[Password]"}');
  });

  it("招待のトークンは 32 バイトの base64url。形式が違えば null", () => {
    const t = InvitationToken.generate();
    expect(t.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(InvitationToken.parse(t.value)?.equals(t)).toBe(true);
    for (const bad of ["", "short", `${t.value}x`, `${t.value.slice(0, 42)}+`])
      expect(InvitationToken.parse(bad), bad).toBeNull();
    expect(JSON.stringify({ t })).toBe('{"t":"[InvitationToken]"}');
  });

  it("初期登録のトークンは 16〜256 文字で空白を含まない", () => {
    expect(SetupToken.generate().value).toHaveLength(43);
    expect(SetupToken.of(repeat("a", 16)).value).toHaveLength(16);
    for (const bad of [repeat("a", 15), repeat("a", 257), "has space token!!"])
      expect(() => SetupToken.of(bad), bad).toThrow(ValidationError);
  });

  it("トークンのハッシュは SHA-256 の16進で、照合は値で行う", async () => {
    const t = InvitationToken.generate();
    const h = await TokenHash.digest(t);
    expect(h.value).toMatch(/^[0-9a-f]{64}$/);
    expect(h.value).toBe((await TokenHash.digest(t)).value);
    expect(h.value).not.toBe((await TokenHash.digest(InvitationToken.generate())).value);
    expect(() => TokenHash.of("xyz")).toThrow(ValidationError);
    expect(() => TokenHash.of(repeat("A", 64))).toThrow(ValidationError);
  });

  it("版は 1 から、瞬間は 0〜9999年末、期間は正の整数", () => {
    expect(Version.initial().next().value).toBe(2);
    for (const bad of [0, 1.5, Number.NaN]) expect(() => Version.of(bad)).toThrow(ValidationError);
    expect(Timestamp.of(0).plusSeconds(60).value).toBe(60);
    expect(Timestamp.of(253_402_300_799).value).toBe(253_402_300_799);
    for (const bad of [-1, 1.5, 253_402_300_800, Number.NaN])
      expect(() => Timestamp.of(bad), String(bad)).toThrow(ValidationError);
    expect(Timestamp.of(1).isBefore(Timestamp.of(2))).toBe(true);
    expect(Duration.ofDays(7).seconds).toBe(604_800);
    for (const bad of [0, -1, 0.5]) expect(() => Duration.ofSeconds(bad)).toThrow(ValidationError);
  });

  it("区分は決められた値だけ", () => {
    expect(EnterpriseSize.of("large").isSme).toBe(false);
    expect(() => EnterpriseSize.of("medium")).toThrow(ValidationError);
    expect(MembershipKind.of("external").isExternal).toBe(true);
    expect(() => MembershipKind.of("admin")).toThrow(ValidationError);
    expect(InvitationKind.of("bootstrap_admin").toMembershipKind().value).toBe("employee");
    expect(InvitationKind.of("external").toMembershipKind().value).toBe("external");
    expect(() => InvitationKind.of("")).toThrow(ValidationError);
  });

  it("監査ログの値: 操作・対象・付帯情報・連番・ハッシュ", () => {
    expect(AuditAction.of("employee.register").value).toBe("employee.register");
    for (const bad of ["employee", "Employee.register", "employee.", `a.${repeat("b", 63)}`])
      expect(() => AuditAction.of(bad), bad).toThrow(ValidationError);
    const id = crypto.randomUUID();
    expect(AuditSubject.ref("employee", { value: id }).value).toBe(`employee:${id}`);
    for (const bad of ["employee", "employee:1", `Employee:${id}`])
      expect(() => AuditSubject.of(bad), bad).toThrow(ValidationError);
    expect(AuditData.of({ code: "0001", n: 1, ok: true, none: null, roles: ["a"] }).value).toEqual({
      code: "0001",
      n: 1,
      ok: true,
      none: null,
      roles: ["a"],
    });
    for (const bad of [
      null,
      [],
      "x",
      { nested: { a: 1 } },
      { "bad-key": 1 },
      { n: Number.NaN },
      { big: repeat("x", 2049) },
    ]) {
      expect(() => AuditData.of(bad), JSON.stringify(bad)).toThrow(ValidationError);
    }
    expect(() => AuditRecordId.of(0)).toThrow(ValidationError);
    expect(ChainSequence.start().next().value).toBe(1);
    expect(() => ChainSequence.of(-1)).toThrow(ValidationError);
    expect(Sha256Hex.GENESIS.value).toBe(repeat("0", 64));
    expect(() => Sha256Hex.of("0")).toThrow(ValidationError);
  });
});
