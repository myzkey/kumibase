import {
  ConflictError,
  AuditAction,
  AuditData,
  AuditSubject,
  auditRecordFromEvent,
  auditHash,
  ChainSequence,
  EnterpriseSize,
  SetupToken,
  Timestamp,
  EmployeeId,
  ForbiddenError,
  NotFoundError,
  Sha256Hex,
  Tenant,
  TenantId,
  TenantName,
  TokenHash,
  UserId,
  ValidationError,
} from "@kumibase/platform-domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type Actor, createPlatform, type Platform } from "../platform.ts";
import type { AuthGateway, MailMessage, PlatformDeps, UnitOfWorkFactory } from "../ports.ts";

/**
 * リポジトリと作業単位の契約テスト(ADR-0003)。インフラ層は、自分の DB を作る harness を渡してこれを走らせる。
 * 同じテストが PostgreSQL・SQLite・D1 で通ることで、DB 間のパリティを保つ。
 */
export type ContractHarness = {
  uow: UnitOfWorkFactory;
  /** 複数テナントを扱えるか(PostgreSQL)。false なら分離のテストは飛ばす */
  multiTenant: boolean;
  /** 初期登録を通さずにテナントを作る(複数テナントのテスト用) */
  seedTenant(tenant: Tenant): Promise<void>;
  /** 特権で監査記録の内容を書き換える(改ざんの再現) */
  tamperAuditRecord(tenantId: string, seq: number): Promise<void>;
  close(): Promise<void>;
};

const SETUP_TOKEN = "setup-token-for-tests";
const PASSWORD = "correct horse battery staple";

/** テスト用の認証の境界。ユーザーをメモリに持つ */
function memoryAuth(): AuthGateway {
  const users = new Map<string, string>();
  return {
    async createPasswordUser({ email }) {
      if (users.has(email)) throw new ConflictError("account_exists");
      const userId = crypto.randomUUID();
      users.set(email, userId);
      return { userId };
    },
  };
}

export function defineRepositoryContract(name: string, makeHarness: () => Promise<ContractHarness>): void {
  describe(`リポジトリと作業単位の契約(${name})`, () => {
    let h: ContractHarness;
    let platform: Platform;
    let deps: PlatformDeps;
    const mails: MailMessage[] = [];
    let now = 1_780_000_000;
    let tenantId = "";
    let admin: Actor;

    beforeAll(async () => {
      h = await makeHarness();
      deps = {
        tokenHashes: { matches: (expected, supplied) => expected.value === supplied.value },
        uow: h.uow,
        auth: memoryAuth(),
        mail: { send: async (m) => void mails.push(m) },
        clock: { now: () => now },
        ids: { next: () => crypto.randomUUID() },
        config: {
          baseUrl: "https://kumibase.test",
          tenancy: h.multiTenant ? "multi" : "single",
          setupTokenHash: (await TokenHash.digest(SetupToken.of(SETUP_TOKEN))).value,
        },
      };
      platform = createPlatform(deps);
      // Establish the shared scenario in a hook, never in a preceding it().
      // Bootstrap's complete assertions are kept in their own independent harness below.
      const setup = await platform.setup.bootstrap({
        setupToken: SETUP_TOKEN,
        tenantName: "株式会社テスト",
        adminEmail: "admin@example.com",
      });
      tenantId = setup.tenantId;
      const accepted = await platform.invitations.acceptAsNewUser({
        token: setup.invitationToken,
        name: "管理者",
        password: PASSWORD,
      });
      admin = await platform.resolveActor(
        { userId: accepted.userId, email: accepted.email },
        h.multiTenant ? tenantId : undefined,
      );
    }, 60_000);
    afterAll(async () => h?.close());

    const tokenOf = (url: string) => url.split("/invite/")[1]!;
    const appendAuditFixtures = async (count: number) => {
      const tx = h.uow.begin();
      for (let index = 0; index < count; index++)
        tx.audit.append(
          auditRecordFromEvent(TenantId.of(tenantId), null, {
            type: AuditAction.of("employee.register"),
            subject: AuditSubject.of(`employee:${crypto.randomUUID()}`),
            data: AuditData.of({ index }),
            occurredAt: Timestamp.of(now),
          }),
        );
      await tx.commit();
    };
    const join = async (email: string, roles: string[], employeeId?: string) => {
      const { url } = await platform.invitations.issue(admin, {
        email,
        kind: "employee",
        roles,
        ...(employeeId ? { employeeId } : {}),
      });
      const { userId } = await platform.invitations.acceptAsNewUser({
        token: tokenOf(url),
        name: "利用者",
        password: PASSWORD,
      });
      return platform.resolveActor({ userId, email }, tenantId);
    };

    it("[AT-001] 初期登録は、正しいトークンでだけ、1回だけできる(同時に走っても1件)", async () => {
      // This harness belongs only to this assertion; no later test consumes its state.
      const isolated = await makeHarness();
      try {
        const isolatedPlatform = createPlatform({
          tokenHashes: { matches: (expected, supplied) => expected.value === supplied.value },
          uow: isolated.uow,
          auth: memoryAuth(),
          mail: { send: async () => undefined },
          clock: { now: () => 1_780_000_000 },
          ids: { next: () => crypto.randomUUID() },
          config: {
            baseUrl: "https://kumibase.test",
            tenancy: isolated.multiTenant ? "multi" : "single",
            setupTokenHash: (await TokenHash.digest(SetupToken.of(SETUP_TOKEN))).value,
          },
        });
        expect(await isolatedPlatform.setup.isRequired()).toBe(true);
        await expect(
          isolatedPlatform.setup.bootstrap({ setupToken: "wrong", tenantName: "会社", adminEmail: "a@example.com" }),
        ).rejects.toBeInstanceOf(ForbiddenError);
        const results = await Promise.allSettled([
          isolatedPlatform.setup.bootstrap({
            setupToken: SETUP_TOKEN,
            tenantName: "株式会社テスト",
            adminEmail: "Admin@Example.com",
          }),
          isolatedPlatform.setup.bootstrap({
            setupToken: SETUP_TOKEN,
            tenantName: "株式会社テスト",
            adminEmail: "admin@example.com",
          }),
        ]);
        const ok = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
        expect(ok).toHaveLength(1);
        expect(await isolatedPlatform.setup.isRequired()).toBe(false);
        await expect(
          isolatedPlatform.setup.bootstrap({ setupToken: SETUP_TOKEN, tenantName: "別", adminEmail: "x@example.com" }),
        ).rejects.toBeInstanceOf(NotFoundError);

        const bootstrapTenantId = ok[0]!.tenantId;
        expect(await isolatedPlatform.invitations.allowsUserCreation("ADMIN@example.com")).toBe(true);
        const accepted = await isolatedPlatform.invitations.acceptAsNewUser({
          token: ok[0]!.invitationToken,
          name: "管理者",
          password: PASSWORD,
        });
        expect(accepted).toMatchObject({ tenantId: bootstrapTenantId, email: "admin@example.com" });
        const bootstrapAdmin = await isolatedPlatform.resolveActor(
          { userId: accepted.userId, email: accepted.email },
          isolated.multiTenant ? bootstrapTenantId : undefined,
        );
        expect([...bootstrapAdmin.membership.roles.keys]).toEqual(["admin"]);
        expect(await isolatedPlatform.invitations.allowsUserCreation("admin@example.com")).toBe(false);
        expect(await isolatedPlatform.membershipsOf({ userId: accepted.userId, email: accepted.email })).toEqual([
          {
            tenantId: bootstrapTenantId,
            tenantName: "株式会社テスト",
            kind: "employee",
            roles: ["admin"],
            employeeId: null,
          },
        ]);
      } finally {
        await isolated.close();
      }
    }, 60_000);

    it("[AT-002] 認証作成後の所属commit失敗でも、再ログインした同じ利用者が既存招待を受諾して回復できる", async () => {
      const isolated = await makeHarness();
      try {
        const auth = memoryAuth();
        const createdUsers: { userId: string; email: string }[] = [];
        let failNextCommit = false;
        const isolatedPlatform = createPlatform({
          tokenHashes: { matches: (expected, supplied) => expected.value === supplied.value },
          uow: {
            begin() {
              const tx = isolated.uow.begin();
              return new Proxy(tx, {
                get(target, key, receiver) {
                  if (key === "commit")
                    return async () => {
                      if (failNextCommit) {
                        failNextCommit = false;
                        throw new ConflictError("injected_membership_commit_failure");
                      }
                      await target.commit();
                    };
                  return Reflect.get(target, key, receiver);
                },
              });
            },
          },
          auth: {
            async createPasswordUser(input) {
              const created = await auth.createPasswordUser(input);
              createdUsers.push({ userId: created.userId, email: input.email });
              failNextCommit = true;
              return created;
            },
          },
          mail: { send: async () => undefined },
          clock: { now: () => 1_780_000_000 },
          ids: { next: () => crypto.randomUUID() },
          config: {
            baseUrl: "https://kumibase.test",
            tenancy: isolated.multiTenant ? "multi" : "single",
            setupTokenHash: (await TokenHash.digest(SetupToken.of(SETUP_TOKEN))).value,
          },
        });
        const setup = await isolatedPlatform.setup.bootstrap({
          setupToken: SETUP_TOKEN,
          tenantName: "回復試験",
          adminEmail: "recover@example.com",
        });
        const before = await isolated.uow.begin().audit.listUnsealed(TenantId.of(setup.tenantId), 100);
        await expect(
          isolatedPlatform.invitations.acceptAsNewUser({
            token: setup.invitationToken,
            name: "管理者",
            password: PASSWORD,
          }),
        ).rejects.toMatchObject({ code: "injected_membership_commit_failure" });
        expect(createdUsers).toHaveLength(1);
        const user = createdUsers[0]!;
        expect(await isolatedPlatform.membershipsOf(user)).toEqual([]);
        expect(await isolatedPlatform.invitations.allowsUserCreation(user.email)).toBe(true);
        expect(await isolated.uow.begin().audit.listUnsealed(TenantId.of(setup.tenantId), 100)).toEqual(before);
        // The real auth boundary authenticates the already-created account; do not create a second account.
        await expect(isolatedPlatform.invitations.acceptAsExistingUser(user, setup.invitationToken)).resolves.toEqual({
          tenantId: setup.tenantId,
        });
        const recovered = await isolatedPlatform.resolveActor(user, isolated.multiTenant ? setup.tenantId : undefined);
        expect([...recovered.membership.roles.keys]).toEqual(["admin"]);
        expect(await isolatedPlatform.membershipsOf(user)).toHaveLength(1);
        expect(await isolatedPlatform.invitations.allowsUserCreation(user.email)).toBe(false);
        await expect(
          isolatedPlatform.invitations.acceptAsExistingUser(user, setup.invitationToken),
        ).rejects.toBeInstanceOf(NotFoundError);
        expect(createdUsers).toHaveLength(1);
      } finally {
        await isolated.close();
      }
    }, 60_000);

    it("招待は1回しか受諾できない(同時に受諾しても1件だけ)", async () => {
      const { url } = await platform.invitations.issue(admin, {
        email: "member@example.com",
        kind: "employee",
        roles: ["member"],
      });
      expect(mails.at(-1)).toMatchObject({ to: "member@example.com" });
      const user = { userId: crypto.randomUUID(), email: "member@example.com" };
      const results = await Promise.allSettled([
        platform.invitations.acceptAsExistingUser(user, tokenOf(url)),
        platform.invitations.acceptAsExistingUser(user, tokenOf(url)),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(await platform.membershipsOf(user)).toHaveLength(1);
      await expect(
        platform.invitations.acceptAsNewUser({ token: tokenOf(url), name: "x", password: PASSWORD }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it("期限切れの招待・別のメールアドレス宛ての招待は受諾できない", async () => {
      const late = await platform.invitations.issue(admin, {
        email: "late@example.com",
        kind: "employee",
        roles: ["member"],
      });
      const other = await platform.invitations.issue(admin, {
        email: "someone@example.com",
        kind: "employee",
        roles: ["member"],
      });
      await expect(
        platform.invitations.acceptAsExistingUser(
          { userId: admin.userId.value, email: "admin@example.com" },
          tokenOf(other.url),
        ),
      ).rejects.toBeInstanceOf(NotFoundError);
      now += 8 * 24 * 3600;
      await expect(
        platform.invitations.acceptAsNewUser({ token: tokenOf(late.url), name: "遅刻", password: PASSWORD }),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect(await platform.invitations.allowsUserCreation("late@example.com")).toBe(false);
    });

    it("値オブジェクトの不変条件に反する入力は、書き込む前に拒否する", async () => {
      await expect(
        platform.invitations.issue(admin, { email: "not-an-email", kind: "employee", roles: ["member"] }),
      ).rejects.toBeInstanceOf(ValidationError);
      await expect(
        platform.invitations.issue(admin, { email: "x@example.com", kind: "employee", roles: ["superuser"] }),
      ).rejects.toBeInstanceOf(ValidationError);
      await expect(
        platform.employees.register(admin, { employeeCode: "社員 1", name: "x", hireDate: "2026-04-01" }),
      ).rejects.toBeInstanceOf(ValidationError);
      await expect(
        platform.employees.register(admin, { employeeCode: "1", name: "x", hireDate: "2026-02-30" }),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(await platform.employees.list(admin)).toEqual([]);
    });

    it("従業員の登録と一覧。社員番号はテナントの中で一意", async () => {
      const e = await platform.employees.register(admin, {
        employeeCode: "0001",
        name: "山田 太郎",
        nameKana: "ヤマダ タロウ",
        hireDate: "2026-04-01",
      });
      expect(e).toMatchObject({
        employeeCode: "0001",
        name: "山田 太郎",
        nameKana: "ヤマダ タロウ",
        hireDate: "2026-04-01",
        retireDate: null,
        version: 1,
      });
      await expect(
        platform.employees.register(admin, { employeeCode: "0001", name: "重複", hireDate: "2026-04-01" }),
      ).rejects.toBeInstanceOf(ConflictError);
      expect(await platform.employees.list(admin)).toEqual([e]);
    });

    it("楽観ロック: 古い版をもとにした更新は競合になる(同時に更新しても1件だけ)", async () => {
      const [e] = await platform.employees.list(admin);
      const results = await Promise.allSettled([
        platform.employees.rename(admin, { employeeId: e!.id, name: "山田 花子", expectedVersion: e!.version }),
        platform.employees.rename(admin, { employeeId: e!.id, name: "山田 次郎", expectedVersion: e!.version }),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(results.find((r) => r.status === "rejected")?.reason).toBeInstanceOf(ConflictError);
      const [after] = await platform.employees.list(admin);
      expect(after!.version).toBe(e!.version + 1);
      await expect(
        platform.employees.rename(admin, { employeeId: e!.id, name: "上書き", expectedVersion: e!.version }),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it("認可: 従業員のロールは登録・招待できず、一覧には本人だけが見える", async () => {
      const [e] = await platform.employees.list(admin);
      const member = await join("self@example.com", ["member"], e!.id);
      await expect(
        platform.employees.register(member, { employeeCode: "9", name: "x", hireDate: "2026-04-01" }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        platform.invitations.issue(member, { email: "x@example.com", kind: "employee", roles: ["admin"] }),
      ).rejects.toBeInstanceOf(ForbiddenError);
      expect((await platform.employees.list(member)).map((x) => x.id)).toEqual([e!.id]);
      // 従業員と結び付いていない member は、誰も見えない
      const loose = await join("loose@example.com", ["member"]);
      expect(await platform.employees.list(loose)).toEqual([]);
    });

    it("監査ログ: 操作ごとに追記され、封印でチェーンが付き、同時の封印でも分岐しない", async () => {
      const before = await platform.audit.verify(tenantId);
      expect(before.ok).toBe(true);
      expect(before.unsealed).toBeGreaterThan(5);
      const counts = await Promise.all([
        platform.audit.seal(tenantId),
        platform.audit.seal(tenantId),
        platform.audit.seal(tenantId),
      ]);
      expect(counts.reduce((a, b) => a + b, 0)).toBe(before.unsealed);
      expect(await platform.audit.verify(tenantId)).toEqual({ ok: true, sealed: before.unsealed, unsealed: 0 });
      const records = await h.uow.begin().audit.listSealed(TenantId.of(tenantId));
      expect(records.map((r) => r.action.value)).toEqual(
        expect.arrayContaining([
          "tenant.create",
          "invitation.issue",
          "invitation.accept",
          "employee.register",
          "employee.rename",
        ]),
      );
      // 監査ログには氏名・メールアドレスを入れない
      const text = JSON.stringify(records.map((r) => r.data));
      expect(text).not.toContain("山田");
      expect(text).not.toContain("@example.com");
    });

    it("監査封印: 別の処理が毎回先に進めても、正常な進捗を再試行上限の枯渇にしない", async () => {
      await platform.audit.seal(tenantId);
      const tenant = TenantId.of(tenantId),
        before = await platform.audit.verify(tenantId);
      await appendAuditFixtures(25);
      let competingCommits = 0;
      const competingPlatform = createPlatform({
        ...deps,
        uow: {
          begin() {
            const tx = h.uow.begin();
            return {
              ...tx,
              async commit() {
                // A real competing transaction commits after this sealer read
                // its head, forcing the stale transaction's DB guard to fail.
                if (competingCommits < 24) {
                  const competing = h.uow.begin(),
                    head = (await competing.audit.readHead(tenant))!,
                    [record] = await competing.audit.listUnsealed(tenant, 1),
                    seq = head.seq.next(),
                    hash = await auditHash(record!, seq, head.hash);
                  competing.audit.seal(tenant, record!.id, { seq, prevHash: head.hash, hash });
                  competing.audit.advanceHead(tenant, head, { seq, hash });
                  await competing.commit();
                  competingCommits++;
                }
                await tx.commit();
              },
            };
          },
        },
      });
      expect(await competingPlatform.audit.seal(tenantId, { batchSize: 1 })).toBe(1);
      expect(competingCommits).toBe(24);
      expect(await platform.audit.verify(tenantId)).toEqual({ ok: true, sealed: before.sealed + 25, unsealed: 0 });
    }, 30_000);

    it("監査封印: 先頭が進まない競合は指定回数で失敗し、先頭と記録を原子的に戻す", async () => {
      await platform.audit.seal(tenantId);
      const before = await platform.audit.verify(tenantId),
        tenant = TenantId.of(tenantId);
      await appendAuditFixtures(1);
      let attempts = 0;
      const blocked = createPlatform({
        ...deps,
        uow: {
          begin() {
            const tx = h.uow.begin();
            return {
              ...tx,
              async commit() {
                attempts++;
                const absentHead = { seq: ChainSequence.start(), hash: Sha256Hex.GENESIS };
                // This real failed DB precondition rolls back both the earlier
                // head claim and event seals on every adapter.
                tx.audit.advanceHead(tenant, absentHead, absentHead);
                await tx.commit();
              },
            };
          },
        },
      });
      await expect(blocked.audit.seal(tenantId, { maxAttempts: 3 })).rejects.toBeInstanceOf(ConflictError);
      expect(attempts).toBe(3);
      expect(await platform.audit.verify(tenantId)).toEqual({ ok: true, sealed: before.sealed, unsealed: 1 });
      expect(await platform.audit.seal(tenantId)).toBe(1);
    });

    it("監査封印: DB障害は競合として再試行せず、元の失敗を伝える", async () => {
      await platform.audit.seal(tenantId);
      const before = await platform.audit.verify(tenantId);
      await appendAuditFixtures(1);
      const failure = new Error("injected_storage_failure");
      let attempts = 0;
      const unavailable = createPlatform({
        ...deps,
        uow: {
          begin() {
            const tx = h.uow.begin();
            return {
              ...tx,
              async commit() {
                attempts++;
                throw failure;
              },
            };
          },
        },
      });
      await expect(unavailable.audit.seal(tenantId)).rejects.toBe(failure);
      expect(attempts).toBe(1);
      expect(await platform.audit.verify(tenantId)).toEqual({ ok: true, sealed: before.sealed, unsealed: 1 });
      expect(await platform.audit.seal(tenantId)).toBe(1);
    });

    it("封印済みkeysetは100行以下で境界・tenant・未封印除外を守る", async () => {
      await platform.audit.seal(tenantId);
      const tenant = TenantId.of(tenantId),
        before = (await h.uow.begin().audit.readHead(tenant))!;
      const tx = h.uow.begin();
      for (let n = 0; n < 3; n++)
        tx.audit.append(
          auditRecordFromEvent(tenant, null, {
            type: AuditAction.of("test.archive"),
            subject: AuditSubject.ref("tenant", tenant),
            occurredAt: Timestamp.of(now),
            data: AuditData.of({ n }),
          }),
        );
      await tx.commit();
      expect(await h.uow.begin().audit.listSealedAfter(tenant, before.seq.value, 100)).toEqual([]);
      await platform.audit.seal(tenantId);
      const page = await h.uow.begin().audit.listSealedAfter(tenant, before.seq.value, 2);
      expect(page.map((record) => record.seal?.seq.value)).toEqual([before.seq.value + 1, before.seq.value + 2]);
      expect(
        (await h.uow.begin().audit.listSealedAfter(tenant, before.seq.value + 2, 2)).map(
          (record) => record.seal?.seq.value,
        ),
      ).toEqual([before.seq.value + 3]);
      expect(await h.uow.begin().audit.listSealedAfter(TenantId.of(crypto.randomUUID()), 0, 100)).toEqual([]);
      await expect(h.uow.begin().audit.listSealedAfter(tenant, -1, 100)).rejects.toThrow(ValidationError);
      await expect(h.uow.begin().audit.listSealedAfter(tenant, 0, 101)).rejects.toThrow(ValidationError);
    });

    it("特権で書き換えられた監査ログは検証で検出できる", async () => {
      await h.tamperAuditRecord(tenantId, 2);
      expect(await platform.audit.verify(tenantId)).toMatchObject({ ok: false, brokenAt: 2 });
    });

    it("テナントの分離: 他テナントの範囲では、読めず・更新できない", async (ctx) => {
      if (!h.multiTenant) ctx.skip();
      const other = Tenant.reconstitute({
        id: TenantId.of(crypto.randomUUID()),
        name: TenantName.of("他社"),
        size: EnterpriseSize.sme(),
        createdAt: Timestamp.of(now),
      });
      await h.seedTenant(other);
      const uow = h.uow.begin();
      const [mine] = await uow.employees.listByTenant(TenantId.of(tenantId));
      expect(await uow.employees.listByTenant(other.id)).toEqual([]);
      expect(await uow.employees.findById(other.id, mine!.id)).toBeNull();
      expect(await uow.employees.findById(TenantId.of(tenantId), EmployeeId.of(crypto.randomUUID()))).toBeNull();
      // 所属していないテナントは、存在しないのと同じ扱い
      await expect(
        platform.resolveActor({ userId: admin.userId.value, email: admin.email.value }, other.id.value),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(
        platform.resolveActor({ userId: UserId.of(crypto.randomUUID()).value, email: "x@example.com" }, tenantId),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
    it("初期管理者の従業員リンクは唯一性と自己再割当禁止を守り、監査つきで確定する", async () => {
      const employee = await platform.employees.register(admin, {
        employeeCode: "LINKADMIN",
        name: "管理者本人",
        hireDate: "2026-04-01",
      });
      const member = (await platform.members.list(admin)).find((m) => m.userId === admin.userId.value)!;
      const linked = await platform.members.change(admin, {
        membershipId: member.id,
        expectedVersion: member.version,
        employeeId: employee.id,
      });
      expect(linked.employeeId).toBe(employee.id);
      const next = await platform.employees.register(admin, {
        employeeCode: "LINKOTHER",
        name: "別の従業員",
        hireDate: "2026-04-01",
      });
      await expect(
        platform.members.change(admin, {
          membershipId: member.id,
          expectedVersion: linked.version,
          employeeId: next.id,
        }),
      ).rejects.toMatchObject({ code: "self_employee_reassignment" });
      const otherMember = await join("link-other@example.test", ["member"]);
      const target = (await platform.members.list(admin)).find((m) => m.userId === otherMember.userId.value)!;
      await expect(
        platform.members.change(admin, {
          membershipId: target.id,
          expectedVersion: target.version,
          employeeId: employee.id,
        }),
      ).rejects.toMatchObject({ code: "employee_already_linked" });
      const events = await platform.audit.events(admin, 0, 200);
      expect(events.items.some((event) => event.action === "membership.link_employee")).toBe(true);
    });
    it("招待メールの送信失敗は発行済みリンクを失わず手動配布へ切り替える", async () => {
      const fallback = createPlatform({
        tokenHashes: { matches: (expected, supplied) => expected.value === supplied.value },
        uow: h.uow,
        auth: memoryAuth(),
        mail: {
          configured: true,
          async send() {
            throw new Error("test mail failure");
          },
        },
        clock: { now: () => now },
        ids: { next: () => crypto.randomUUID() },
        config: { baseUrl: "https://kumibase.test", tenancy: h.multiTenant ? "multi" : "single", setupTokenHash: null },
      });
      const issued = await fallback.invitations.issue(admin, {
        email: "manual-fallback@example.test",
        kind: "external",
        roles: ["advisor"],
      });
      expect(issued.manualDelivery).toBe(true);
      expect(issued.url).toContain("/invite/");
    });
  });
}
