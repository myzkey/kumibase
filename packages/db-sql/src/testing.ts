import { LIMITS } from "@kumibase/platform-domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { SqlValue } from "./executor.ts";

/**
 * DB の制約の契約テスト。アプリを通さずに SQL を直接流し、値オブジェクトと同じ不変条件を DB が守ることを確かめる。
 * アプリを通らない書き込み(手で流した SQL・マイグレーションの誤り)で不正な値が入るのを防ぐため。
 * プレースホルダは ? で書く(PostgreSQL の harness が置き換える)。
 */
export type ConstraintHarness = {
  /** 特権で SQL を実行する(RLS は迂回してよいが、CHECK 制約は効いていること) */
  run(sql: string, params: readonly SqlValue[]): Promise<void>;
  close(): Promise<void>;
};

const uuid = () => crypto.randomUUID();
const HEX = "a".repeat(64);
const EMOJI = (n: number) => "😀".repeat(n);
/** 拒否の理由が CHECK 制約の違反であること(構文の誤りなど、別の理由の失敗を合格にしない) */
const CHECK_VIOLATION = /check constraint/i;

export function defineSchemaConstraintContract(name: string, makeHarness: () => Promise<ConstraintHarness>): void {
  describe(`DB の制約(${name})`, () => {
    let h: ConstraintHarness;
    const tenant = uuid();
    const employee = uuid();

    const insertTenant = (o: Partial<{ id: string; name: string; size: string; createdAt: number }> = {}) =>
      h.run("INSERT INTO tenants (id, name, enterprise_size, created_at) VALUES (?, ?, ?, ?)", [
        o.id ?? uuid(),
        o.name ?? "会社",
        o.size ?? "sme",
        o.createdAt ?? 100,
      ]);
    const insertEmployee = (o: Record<string, SqlValue> = {}) =>
      h.run(
        "INSERT INTO employees (id, tenant_id, employee_code, name, name_kana, hire_date, retire_date, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          o.id ?? uuid(),
          tenant,
          o.code ?? `E${Math.floor(Math.random() * 1e9)}`,
          o.name ?? "山田 太郎",
          o.kana ?? null,
          o.hire ?? "2026-04-01",
          o.retire ?? null,
          o.version ?? 1,
          o.created ?? 100,
          o.updated ?? 100,
        ],
      );
    const insertMembership = (o: Record<string, SqlValue> = {}) =>
      h.run(
        "INSERT INTO memberships (id, tenant_id, user_id, kind, employee_id, roles, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [uuid(), tenant, o.user ?? uuid(), o.kind ?? "employee", null, o.roles ?? '["member"]', 100],
      );
    const insertInvitation = (o: Record<string, SqlValue> = {}) =>
      h.run(
        "INSERT INTO invitations (id, tenant_id, email, kind, employee_id, roles, token_hash, expires_at, accepted_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          uuid(),
          tenant,
          o.email ?? "taro@example.com",
          o.kind ?? "employee",
          null,
          '["member"]',
          o.hash ?? crypto.randomUUID().replaceAll("-", "").repeat(2),
          o.expires ?? 200,
          o.accepted ?? null,
          o.created ?? 100,
        ],
      );
    const insertAudit = (o: Record<string, SqlValue> = {}) =>
      h.run(
        "INSERT INTO audit_events (tenant_id, occurred_at, actor_user_id, action, subject, data, seq, prev_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          tenant,
          100,
          null,
          o.action ?? "employee.register",
          o.subject ?? `employee:${employee}`,
          o.data ?? "{}",
          o.seq ?? null,
          o.prev ?? null,
          o.hash ?? null,
        ],
      );

    beforeAll(async () => {
      h = await makeHarness();
      await insertTenant({ id: tenant });
      await insertEmployee({ id: employee });
    }, 60_000);
    afterAll(async () => h?.close());

    it("正しい行は入る(拒否が制約によるものであることの前提)", async () => {
      await expect(
        insertEmployee({ kana: "ヤマダ タロウ", retire: "2026-04-01", updated: 200 }),
      ).resolves.toBeUndefined();
      await expect(insertMembership()).resolves.toBeUndefined();
      await expect(insertInvitation()).resolves.toBeUndefined();
      await expect(insertAudit({ data: '{"code":"0001"}' })).resolves.toBeUndefined();
      await expect(insertAudit({ seq: 1, prev: "0".repeat(64), hash: HEX })).resolves.toBeUndefined();
    });

    it("文字数は上限ちょうどまで入り、1文字でも超えれば拒否する(コードポイントで数える)", async () => {
      // 上限はドメインの LIMITS から取る(値オブジェクトと DB の制約がずれたら、ここで分かる)
      await expect(insertTenant({ name: EMOJI(LIMITS.tenantName.max) })).resolves.toBeUndefined();
      await expect(insertTenant({ name: EMOJI(LIMITS.tenantName.max + 1) })).rejects.toThrow(CHECK_VIOLATION);
      await expect(insertEmployee({ name: EMOJI(LIMITS.personName.max) })).resolves.toBeUndefined();
      await expect(insertEmployee({ name: EMOJI(LIMITS.personName.max + 1) })).rejects.toThrow(CHECK_VIOLATION);
      await expect(insertEmployee({ kana: "ア".repeat(LIMITS.personNameKana.max) })).resolves.toBeUndefined();
      await expect(insertEmployee({ kana: "ア".repeat(LIMITS.personNameKana.max + 1) })).rejects.toThrow(
        CHECK_VIOLATION,
      );
      await expect(insertEmployee({ code: "9".repeat(LIMITS.employeeCode.max) })).resolves.toBeUndefined();
      await expect(insertEmployee({ code: "9".repeat(LIMITS.employeeCode.max + 1) })).rejects.toThrow(CHECK_VIOLATION);
    });

    it.each([
      ["テナント: 空の名前", () => insertTenant({ name: "" })],
      ["テナント: 規模が想定外", () => insertTenant({ size: "medium" })],
      ["テナント: ID が UUID でない", () => insertTenant({ id: "tenant-1" })],
      ["テナント: 作成日時が負", () => insertTenant({ createdAt: -1 })],
      ["従業員: 社員番号に空白", () => insertEmployee({ code: "E 1" })],
      ["従業員: 社員番号に全角", () => insertEmployee({ code: "社員1" })],
      ["従業員: 空の氏名", () => insertEmployee({ name: "" })],
      ["従業員: 入社日の形式", () => insertEmployee({ hire: "2026/04/01" })],
      ["従業員: 退職日が入社日より前", () => insertEmployee({ retire: "2026-03-31" })],
      ["従業員: 版が 0", () => insertEmployee({ version: 0 })],
      ["従業員: 更新日時が作成日時より前", () => insertEmployee({ updated: 99 })],
      ["所属: 種類が想定外", () => insertMembership({ kind: "admin" })],
      ["所属: ロールが配列でない", () => insertMembership({ roles: '{"admin":true}' })],
      ["所属: ロールが JSON でない", () => insertMembership({ roles: "admin" })],
      ["所属: ユーザー ID が UUID でない", () => insertMembership({ user: "user-1" })],
      ["招待: メールアドレスが大文字を含む", () => insertInvitation({ email: "Taro@example.com" })],
      ["招待: メールアドレスに @ が無い", () => insertInvitation({ email: "taro.example.com" })],
      [
        "招待: @ の前が上限を超える",
        () => insertInvitation({ email: `${"a".repeat(LIMITS.email.localPartMax + 1)}@example.com` }),
      ],
      ["招待: 種類が想定外", () => insertInvitation({ kind: "root" })],
      ["招待: トークンのハッシュの形式", () => insertInvitation({ hash: "xyz" })],
      ["招待: 期限が作成日時以前", () => insertInvitation({ expires: 100 })],
      ["招待: 受諾日時が作成日時より前", () => insertInvitation({ accepted: 99 })],
      ["監査: 操作の形式", () => insertAudit({ action: "Employee" })],
      ["監査: 対象の形式", () => insertAudit({ subject: "employee" })],
      ["監査: 付帯情報がオブジェクトでない", () => insertAudit({ data: "[]" })],
      ["監査: 付帯情報が 2 KiB を超える", () => insertAudit({ data: JSON.stringify({ x: "x".repeat(2048) }) })],
      ["監査: 封印の列が一部だけ埋まっている", () => insertAudit({ seq: 2, prev: HEX })],
      ["監査: ハッシュの形式", () => insertAudit({ seq: 3, prev: HEX, hash: "x" })],
      [
        "監査の先頭: 連番が負",
        () => h.run("INSERT INTO audit_heads (tenant_id, seq, hash) VALUES (?, ?, ?)", [tenant, -1, HEX]),
      ],
    ])("不正な行は拒否する: %s", async (_label, insert) => {
      await expect(insert()).rejects.toThrow(CHECK_VIOLATION);
    });
  });
}

export * from "./business-testing.ts";
export * from "./business-constraint-testing.ts";
export * from "./attendance-application-testing.ts";
export * from "./operations-testing.ts";
