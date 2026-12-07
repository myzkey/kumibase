import {
  type AggregateRoot,
  type AuditContext,
  type AuditHead,
  type AuditRecordId,
  type AuditSeal,
  auditHash,
  auditRecordFromEvent,
  CalendarDate,
  ConflictError,
  EmailAddress,
  Employee,
  EmployeeCode,
  EmployeeId,
  Duration,
  EnterpriseSize,
  ForbiddenError,
  Invitation,
  InvitationId,
  InvitationKind,
  InvitationToken,
  type Membership,
  MembershipId,
  NotFoundError,
  Password,
  PersonName,
  PersonNameKana,
  RoleSet,
  SetupToken,
  Tenant,
  TenantId,
  TenantName,
  Timestamp,
  TokenHash,
  UserId,
  ValidationError,
  verifyAuditRecords,
  type AuditVerification,
} from "@kumibase/platform-domain";

import { type EmployeeDto, type MembershipDto, toEmployeeDto } from "./dto.ts";
import type { AuthenticatedUser, PlatformDeps, UnitOfWork } from "./ports.ts";

/** リクエストを行う人。ログイン中のユーザーと、選んだテナントでの所属 */
export type Actor = { userId: UserId; email: EmailAddress; membership: Membership; auditContext?: AuditContext };

/**
 * 共通基盤のユースケース。入力は生の値で受け取り、値オブジェクトに変換してから集約に渡す。
 * HTTP・DB・認証ライブラリを知らない。
 */
export function createPlatform(deps: PlatformDeps) {
  const { config } = deps;
  const validFor = Duration.ofSeconds(config.invitationTtlSeconds ?? 7 * 24 * 3600);
  const newId = () => deps.ids.next();
  const now = () => Timestamp.of(deps.clock.now());

  /** 集約のイベントを監査記録として、同じ作業単位に積む */
  const recordEvents = (uow: UnitOfWork, tenantId: TenantId, actor: UserId | null, ...aggregates: AggregateRoot[]) => {
    for (const a of aggregates)
      for (const e of a.pullEvents()) uow.audit.append(auditRecordFromEvent(tenantId, actor, e));
  };

  const findPendingInvitation = async (uow: UnitOfWork, rawToken: string): Promise<Invitation> => {
    // 形式の違うトークンも、見つからない招待と同じに扱う(招待の有無を区別させない)
    const token = InvitationToken.parse(rawToken);
    const invitation = token ? await uow.invitations.findByTokenHash(await TokenHash.digest(token)) : null;
    if (!invitation || !invitation.isPending(now())) throw new NotFoundError("invalid_invitation");
    return invitation;
  };

  const accept = async (uow: UnitOfWork, invitation: Invitation, userId: UserId, email: EmailAddress) => {
    const membership = invitation.accept({ userId, email, membershipId: MembershipId.of(newId()), now: now() });
    uow.invitations.saveAcceptance(invitation);
    uow.memberships.add(membership);
    recordEvents(uow, invitation.tenantId, userId, invitation, membership);
    await uow.commit();
  };

  return {
    setup: {
      /** 初期登録が必要か(テナントがまだ無い) */
      async isRequired(): Promise<boolean> {
        return (await deps.uow.begin().tenants.count()) === 0;
      },

      /**
       * 初期登録: 最初のテナントと「初期管理者の招待」を作る(ADR-0008)。
       * 返す招待のトークンで、通常の招待の受諾と同じ流れで管理者を作る。
       */
      async bootstrap(input: {
        setupToken: string;
        tenantName: string;
        adminEmail: string;
        sme?: boolean;
      }): Promise<{ tenantId: string; invitationToken: string }> {
        const expected = config.setupTokenHash === null ? null : TokenHash.of(config.setupTokenHash);
        // 形式の違うトークンも、違うトークンと同じ応答にする
        let given: TokenHash | null = null;
        try {
          given = await TokenHash.digest(SetupToken.of(input.setupToken));
        } catch (e) {
          if (!(e instanceof ValidationError)) throw e;
        }
        if (!expected || !given || !deps.tokenHashes.matches(expected, given))
          throw new ForbiddenError("invalid_setup_token");
        const name = TenantName.of(input.tenantName);
        const email = EmailAddress.of(input.adminEmail);
        const uow = deps.uow.begin();
        if ((await uow.tenants.count()) > 0) throw new NotFoundError("setup_completed");

        const at = now();
        const tenant = Tenant.create({
          id: TenantId.of(newId()),
          name,
          size: EnterpriseSize.of(input.sme === false ? "large" : "sme"),
          createdAt: at,
        });
        const token = InvitationToken.generate();
        const invitation = Invitation.issue({
          id: InvitationId.of(newId()),
          tenantId: tenant.id,
          email,
          kind: InvitationKind.of("bootstrap_admin"),
          employeeId: null,
          roles: RoleSet.of(["admin"]),
          tokenHash: await TokenHash.digest(token),
          now: at,
          validFor,
        });
        uow.tenants.addFirst(tenant);
        uow.audit.startChain(tenant.id);
        uow.invitations.add(invitation);
        recordEvents(uow, tenant.id, null, tenant, invitation);
        await uow.commit();
        return { tenantId: tenant.id.value, invitationToken: token.value };
      },
    },

    /** リクエストを行う人を決める。所属していないテナントは存在しないのと同じ扱い */
    async resolveActor(user: AuthenticatedUser, requestedTenantId: string | undefined): Promise<Actor> {
      const uow = deps.uow.begin();
      const userId = UserId.of(user.userId);
      let tenantId = requestedTenantId === undefined ? undefined : TenantId.of(requestedTenantId);
      if (!tenantId && config.tenancy === "single") tenantId = (await uow.tenants.listAll())[0]?.id;
      if (!tenantId) throw new ValidationError("tenant_required");
      const membership = (await uow.memberships.listByUser(userId)).find((m) => m.tenantId.equals(tenantId));
      if (!membership || !membership.isActive) throw new NotFoundError("not_found");
      return { userId, email: EmailAddress.of(user.email), membership };
    },

    async membershipsOf(user: AuthenticatedUser): Promise<MembershipDto[]> {
      const uow = deps.uow.begin();
      const memberships = (await uow.memberships.listByUser(UserId.of(user.userId))).filter((m) => m.isActive);
      return Promise.all(
        memberships.map(async (m) => ({
          tenantId: m.tenantId.value,
          tenantName: (await uow.tenants.findById(m.tenantId))?.name.value ?? "",
          kind: m.kind.value,
          roles: [...m.roles.keys],
          employeeId: m.employeeId?.value ?? null,
        })),
      );
    },

    members: {
      async list(actor: Actor) {
        actor.membership.authorize("member.manage");
        const rows = await deps.uow.begin().memberships.listByTenant(actor.membership.tenantId);
        return Promise.all(
          rows.map(async (m) => {
            const user = await deps.auth.lookupUser?.(m.userId.value);
            return {
              id: m.id.value,
              userId: m.userId.value,
              userName: user?.name ?? null,
              email: user?.email ?? null,
              employeeId: m.employeeId?.value ?? null,
              kind: m.kind.value,
              roles: [...m.roles.keys],
              suspendedAt: m.suspendedAt?.value ?? null,
              version: m.version.value,
            };
          }),
        );
      },
      async change(
        actor: Actor,
        input: {
          membershipId: string;
          expectedVersion: number;
          roles?: string[];
          suspend?: boolean;
          employeeId?: string | null;
        },
      ) {
        actor.membership.authorize("tenant.manage");
        const tx = deps.uow.begin(),
          t = actor.membership.tenantId;
        const revision = await tx.revision.read(t);
        const all = await tx.memberships.listByTenant(t),
          m = all.find((v) => v.id.equals(MembershipId.of(input.membershipId)));
        if (!m) throw new NotFoundError("membership_not_found");
        if (m.version.value !== input.expectedVersion) throw new ConflictError("stale_version");
        if (m.userId.equals(actor.userId) && (input.roles !== undefined || input.suspend !== undefined))
          throw new ForbiddenError("self_role_change");
        if (input.employeeId !== undefined) {
          const eid = input.employeeId === null ? null : EmployeeId.of(input.employeeId);
          if (eid) {
            const employee = await tx.employees.findById(t, eid);
            if (!employee) throw new NotFoundError("employee_not_found");
            const employment = await tx.employmentHistories.findByEmployee(t, eid);
            const wid = employment?.history.latest.value.workplaceId;
            const workplace = wid ? await tx.workplaces.findById(t, wid) : null;
            const at = now();
            const today = CalendarDate.of(
              deps.time
                ? deps.time.dateAt(at.value, workplace?.timeZone.value ?? "Asia/Tokyo")
                : new Date(at.value * 1000).toISOString().slice(0, 10),
            );
            if (employee.hireDate.isAfter(today) || (employee.retireDate && employee.retireDate.isBefore(today)))
              throw new ValidationError("employee_not_active");
            if (all.some((v) => !v.id.equals(m.id) && v.employeeId?.equals(eid)))
              throw new ConflictError("employee_already_linked");
            if (await tx.invitations.hasPendingEmployee(t, eid, at))
              throw new ConflictError("employee_invitation_pending");
          }
          m.linkEmployee(eid, actor.userId, now());
        }
        if (input.roles) m.changeRoles(RoleSet.of(input.roles), actor.userId, now());
        if (input.suspend !== undefined) {
          if (input.suspend) m.suspend(actor.userId, now());
          else m.reactivate(actor.userId, now());
        }
        if (!all.some((v) => v.isActive && v.roles.keys.includes("admin")))
          throw new ForbiddenError("last_admin_required");
        // 全membershipを同世代で検査し、同時の最後の管理者の剥奪を防ぐ。
        tx.revision.expect(t, revision);
        tx.memberships.update(m);
        for (const e of m.pullEvents()) tx.audit.append(auditRecordFromEvent(t, actor.userId, e, actor.auditContext));
        await tx.commit();
        return {
          id: m.id.value,
          version: m.version.next().value,
          suspendedAt: m.suspendedAt?.value ?? null,
          roles: [...m.roles.keys],
          employeeId: m.employeeId?.value ?? null,
        };
      },
    },

    invitations: {
      /** 招待を作り、メールで送る。メールが届かない環境のため、リンクも返す */
      async issue(
        actor: Actor,
        input: { email: string; kind: string; roles: string[]; employeeId?: string },
      ): Promise<{ invitationId: string; url: string; manualDelivery: boolean }> {
        actor.membership.authorize("invitation.manage");
        // 外から作れるのは従業員・外部の利用者の招待だけ。初期管理者の招待は初期登録だけが作る
        const kind = InvitationKind.of(input.kind);
        if (kind.value === "bootstrap_admin") throw new ValidationError("invalid_invitation_kind");
        const email = EmailAddress.of(input.email);
        const roles = RoleSet.of(input.roles);
        if (roles.keys.includes("admin") && !actor.membership.roles.keys.includes("admin"))
          throw new ForbiddenError("admin_grant_requires_admin");
        const tenantId = actor.membership.tenantId;
        const uow = deps.uow.begin();
        const employeeId = input.employeeId === undefined ? null : EmployeeId.of(input.employeeId);
        const revision = await uow.revision.read(tenantId);
        if (employeeId) {
          const employee = await uow.employees.findById(tenantId, employeeId);
          if (!employee) throw new NotFoundError("employee_not_found");
          const today = CalendarDate.of(
            deps.time
              ? deps.time.dateAt(now().value, "Asia/Tokyo")
              : new Date(now().value * 1000).toISOString().slice(0, 10),
          );
          if (employee.hireDate.isAfter(today) || (employee.retireDate && employee.retireDate.isBefore(today)))
            throw new ValidationError("employee_not_active");
          if ((await uow.memberships.listByTenant(tenantId)).some((m) => m.employeeId?.equals(employeeId)))
            throw new ConflictError("employee_already_linked");
        }
        uow.revision.expect(tenantId, revision);
        const token = InvitationToken.generate();
        const invitation = Invitation.issue({
          id: InvitationId.of(newId()),
          tenantId,
          email,
          kind,
          employeeId,
          roles,
          tokenHash: await TokenHash.digest(token),
          now: now(),
          validFor,
        });
        uow.invitations.add(invitation);
        for (const e of invitation.pullEvents())
          uow.audit.append(auditRecordFromEvent(tenantId, actor.userId, e, actor.auditContext));
        await uow.commit();

        const url = `${config.baseUrl.replace(/\/$/, "")}/invite/${token.value}`;
        const tenant = await deps.uow.begin().tenants.findById(tenantId);
        // 本文に利用者の入力を入れない。テナント名は管理者が決めたもの
        let manualDelivery = deps.mail.configured === false;
        if (!manualDelivery) {
          try {
            await deps.mail.send({
              to: email.value,
              subject: `${tenant?.name.value ?? "kumibase"} への招待`,
              text: `次のリンクから登録してください(${Math.round(validFor.seconds / 86400)}日間有効)。\n${url}`,
            });
          } catch {
            manualDelivery = true;
          }
        }
        // commit済みの招待を見失わない。失敗時も同じリンクを手渡せるよう返す。
        return { invitationId: invitation.id.value, url, manualDelivery };
      },

      /** 新しいユーザーとして招待を受諾する(ユーザーを作り、所属を作る) */
      async acceptAsNewUser(input: {
        token: string;
        name: string;
        password: string;
      }): Promise<{ userId: string; email: string; tenantId: string }> {
        const uow = deps.uow.begin();
        const invitation = await findPendingInvitation(uow, input.token);
        const name = PersonName.of(input.name);
        // 長さは認証の境界に渡す前に確かめる(上限はハッシュの計算量を抑えるため)
        const password = Password.of(input.password);
        const created = await deps.auth.createPasswordUser({
          email: invitation.email.value,
          name: name.value,
          password: password.value,
        });
        const userId = UserId.of(created.userId);
        await accept(uow, invitation, userId, invitation.email);
        return { userId: userId.value, email: invitation.email.value, tenantId: invitation.tenantId.value };
      },

      /** すでにアカウントを持つ人(2社目に招待された社労士など)が、ログインしたうえで受諾する */
      async acceptAsExistingUser(user: AuthenticatedUser, token: string): Promise<{ tenantId: string }> {
        const uow = deps.uow.begin();
        const invitation = await findPendingInvitation(uow, token);
        const userId = UserId.of(user.userId);
        const email = EmailAddress.of(user.email);
        // 宛先の照合を先に行う。他人宛ての招待について「すでに所属している」などの情報を返さない
        if (!invitation.email.equals(email)) throw new NotFoundError("invalid_invitation");
        if ((await uow.memberships.listByUser(userId)).some((m) => m.tenantId.equals(invitation.tenantId)))
          throw new ConflictError("already_member");
        await accept(uow, invitation, userId, email);
        return { tenantId: invitation.tenantId.value };
      },

      /** ユーザーの作成を許すか(認証の境界がユーザーを作る直前に確かめる) */
      async allowsUserCreation(email: string): Promise<boolean> {
        return deps.uow.begin().invitations.hasPendingFor(EmailAddress.of(email), now());
      },
    },

    employees: {
      async list(actor: Actor): Promise<EmployeeDto[]> {
        const scope = actor.membership.authorize("member.view");
        const all = await deps.uow.begin().employees.listByTenant(actor.membership.tenantId);
        const own = actor.membership.employeeId;
        return all.filter((e) => scope === "tenant" || (own !== null && e.id.equals(own))).map(toEmployeeDto);
      },

      async register(
        actor: Actor,
        input: { employeeCode: string; name: string; nameKana?: string | null; hireDate: string },
      ): Promise<EmployeeDto> {
        actor.membership.authorize("member.manage");
        const employee = Employee.register({
          id: EmployeeId.of(newId()),
          tenantId: actor.membership.tenantId,
          code: EmployeeCode.of(input.employeeCode),
          name: PersonName.of(input.name),
          nameKana: input.nameKana ? PersonNameKana.of(input.nameKana) : null,
          hireDate: CalendarDate.of(input.hireDate),
          now: now(),
        });
        const uow = deps.uow.begin();
        uow.employees.add(employee);
        for (const e of employee.pullEvents())
          uow.audit.append(auditRecordFromEvent(employee.tenantId, actor.userId, e, actor.auditContext));
        await uow.commit();
        return toEmployeeDto(employee);
      },

      /** 版を確かめて更新する。他の人が先に更新していれば ConflictError */
      async rename(
        actor: Actor,
        input: { employeeId: string; name: string; nameKana?: string | null; expectedVersion: number },
      ): Promise<EmployeeDto> {
        actor.membership.authorize("member.manage");
        const uow = deps.uow.begin();
        const employee = await uow.employees.findById(actor.membership.tenantId, EmployeeId.of(input.employeeId));
        if (!employee) throw new NotFoundError("not_found");
        // 画面で見ていた版と、いま読み込んだ版が違えば、他の人の更新を上書きしない
        if (employee.version.value !== input.expectedVersion) throw new ConflictError("stale_version");
        employee.rename(PersonName.of(input.name), input.nameKana ? PersonNameKana.of(input.nameKana) : null, now());
        uow.employees.update(employee);
        for (const e of employee.pullEvents())
          uow.audit.append(auditRecordFromEvent(employee.tenantId, actor.userId, e, actor.auditContext));
        await uow.commit();
        return { ...toEmployeeDto(employee), version: employee.version.value + 1 };
      },
    },

    audit: {
      /**
       * 未封印の監査記録に、追記された順でチェーンを付ける(ADR-0006)。封印した件数を返す。
       * 先頭の条件付き更新で同時実行の一方だけが成功する。別処理の進捗は失敗に数えない。
       * maxAttempts は同じチェーン先頭で進捗がない競合の上限。成功したバッチごとにもリセットする。
       */
      async seal(tenantId: string, opts: { batchSize?: number; maxAttempts?: number } = {}): Promise<number> {
        const id = TenantId.of(tenantId);
        let sealed = 0,
          attempt = 1,
          contention = 0;
        let observedHead: AuditHead | null = null;
        for (;;) {
          const uow = deps.uow.begin();
          const head = await uow.audit.readHead(id);
          if (!head) throw new Error(`audit chain is not started for tenant ${tenantId}`);
          if (observedHead && head.seq.value > observedHead.seq.value) attempt = 1;
          observedHead = head;
          const records = await uow.audit.listUnsealed(id, opts.batchSize ?? 100);
          if (records.length === 0) return sealed;
          let seq = head.seq;
          let prev = head.hash;
          const seals: { id: AuditRecordId; value: AuditSeal }[] = [];
          for (const r of records) {
            seq = seq.next();
            const hash = await auditHash(r, seq, prev);
            seals.push({ id: r.id, value: { seq, prevHash: prev, hash } });
            prev = hash;
          }
          // Claim the observed head before assigning event sequence numbers.
          // The head and all event seals still commit or roll back together.
          uow.audit.advanceHead(id, head, { seq, hash: prev });
          for (const seal of seals) uow.audit.seal(id, seal.id, seal.value);
          try {
            await uow.commit();
            sealed += records.length;
            attempt = 1;
            contention = 0;
          } catch (e) {
            if (!(e instanceof ConflictError)) throw e;
            if (attempt >= (opts.maxAttempts ?? 20)) {
              const current = await deps.uow.begin().audit.readHead(id);
              if (!current || current.seq.value <= head.seq.value) throw e;
              attempt = 1;
            } else attempt += 1;
            // Keep losing sealers from immediately colliding with the next
            // batch again, even when another sealer is making progress.
            contention = Math.min(contention + 1, 6);
            await new Promise((r) => setTimeout(r, Math.random() * Math.min(1000, 20 * 2 ** contention)));
          }
        }
      },

      async events(actor: Actor, after = 0, limit = 100) {
        actor.membership.authorize("audit.view");
        if (!Number.isSafeInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 200)
          throw new ValidationError("invalid_audit_page");
        const rows = await deps.uow.begin().audit.listPage(actor.membership.tenantId, after, limit);
        return {
          items: rows.map((r) => ({
            id: r.id.value,
            at: r.occurredAt.value,
            actorUserId: r.actorUserId?.value ?? null,
            action: r.action.value,
            subject: r.subject.value,
            data: r.data.value,
            sealed: r.seal !== null,
          })),
          next: rows.length === limit ? rows.at(-1)!.id.value : null,
        };
      },
      async verify(tenantId: string): Promise<AuditVerification> {
        const id = TenantId.of(tenantId);
        // headの取得を挟み、同時封印の途中を改ざんと誤判定しない。
        for (let attempt = 0; attempt < 3; attempt++) {
          const uow = deps.uow.begin(),
            before = await uow.audit.readHead(id),
            records = await uow.audit.listSealed(id),
            count = await uow.audit.countUnsealed(id),
            after = await uow.audit.readHead(id);
          if (before?.seq.value === after?.seq.value && before?.hash.value === after?.hash.value)
            return verifyAuditRecords(records, count, after);
        }
        throw new ConflictError("audit_verification_busy");
      },
    },
  };
}

export type Platform = ReturnType<typeof createPlatform>;
