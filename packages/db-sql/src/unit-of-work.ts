import type { AttendanceUnitOfWork, AttendanceUnitOfWorkFactory } from "@kumibase/attendance-application";
import {
  AuditAction,
  AuditData,
  type AuditRecord,
  AuditRecordId,
  type AuditRepository,
  AuditSubject,
  CalendarDate,
  ChainSequence,
  EmailAddress,
  Employee,
  EmployeeCode,
  EmployeeId,
  type EmployeeRepository,
  EnterpriseSize,
  Invitation,
  InvitationId,
  InvitationKind,
  type InvitationRepository,
  Membership,
  MembershipId,
  MembershipKind,
  type MembershipRepository,
  PersonName,
  PersonNameKana,
  RoleSet,
  Sha256Hex,
  Tenant,
  TenantId,
  TenantName,
  type TenantRepository,
  TokenHash,
  UserId,
  Version,
  ValidationError,
} from "@kumibase/platform-domain";

import { attendanceRepositories } from "./attendance-repositories.ts";
import type { Row, SqlExecutor, SqlStatement, SqlValue } from "./executor.ts";
import { idempotencyRepository } from "./idempotency-repository.ts";
import { integrationRepository, stageWebhookEvents } from "./integration-repository.ts";
import type { PersonnelCipher } from "./personnel-cipher.ts";
import { platformRepositories } from "./platform-repositories.ts";
import type { Defer } from "./repository-context.ts";
import { RowShapeError, str, strOrNull, num, numOrNull, ts, tsOrNull, json, stringArray } from "./row.ts";

/**
 * 作業単位とリポジトリの SQL の実装(インフラ層)。3つの DB で同じ SQL を使い、方言の違いは実行部に閉じる。
 * - 読み取りはすぐに DB を読み、行を値オブジェクト・集約に戻す
 * - 変更(add・update など)は作業単位に文を積むだけで、commit でまとめて確定する(ADR-0005)
 * - テナントのデータは常に tenant_id で絞り込む(ADR-0004)
 */

/* ---------- 行から集約へ(すべての列を値オブジェクトの生成を通して読む) ---------- */

const toTenant = (r: Row) =>
  Tenant.reconstitute({
    id: TenantId.of(str(r, "id")),
    name: TenantName.of(str(r, "name")),
    size: EnterpriseSize.of(str(r, "enterprise_size")),
    createdAt: ts(r, "created_at"),
  });

const toEmployee = (r: Row) => {
  const kana = strOrNull(r, "name_kana");
  const retire = strOrNull(r, "retire_date");
  return Employee.reconstitute({
    id: EmployeeId.of(str(r, "id")),
    tenantId: TenantId.of(str(r, "tenant_id")),
    code: EmployeeCode.of(str(r, "employee_code")),
    name: PersonName.of(str(r, "name")),
    nameKana: kana === null ? null : PersonNameKana.of(kana),
    hireDate: CalendarDate.of(str(r, "hire_date")),
    retireDate: retire === null ? null : CalendarDate.of(retire),
    version: Version.of(num(r, "version")),
    createdAt: ts(r, "created_at"),
    updatedAt: ts(r, "updated_at"),
  });
};

const toMembership = (r: Row) => {
  const employeeId = strOrNull(r, "employee_id");
  return Membership.reconstitute({
    id: MembershipId.of(str(r, "id")),
    tenantId: TenantId.of(str(r, "tenant_id")),
    userId: UserId.of(str(r, "user_id")),
    kind: MembershipKind.of(str(r, "kind")),
    employeeId: employeeId === null ? null : EmployeeId.of(employeeId),
    roles: RoleSet.of(stringArray(r, "roles")),
    version: Version.of(num(r, "version")),
    suspendedAt: tsOrNull(r, "suspended_at"),
    createdAt: ts(r, "created_at"),
  });
};

const toInvitation = (r: Row) => {
  const employeeId = strOrNull(r, "employee_id");
  return Invitation.reconstitute({
    id: InvitationId.of(str(r, "id")),
    tenantId: TenantId.of(str(r, "tenant_id")),
    email: EmailAddress.of(str(r, "email")),
    kind: InvitationKind.of(str(r, "kind")),
    employeeId: employeeId === null ? null : EmployeeId.of(employeeId),
    roles: RoleSet.of(stringArray(r, "roles")),
    tokenHash: TokenHash.of(str(r, "token_hash")),
    expiresAt: ts(r, "expires_at"),
    acceptedAt: tsOrNull(r, "accepted_at"),
    createdAt: ts(r, "created_at"),
  });
};

const toAuditRecord = (r: Row): AuditRecord => {
  const actor = strOrNull(r, "actor_user_id");
  const seq = numOrNull(r, "seq");
  const prevHash = strOrNull(r, "prev_hash");
  const hash = strOrNull(r, "hash");
  const sealed = seq !== null && prevHash !== null && hash !== null;
  // 封印の列は、すべて埋まっているか、すべて空のどちらか(DB の CHECK 制約でも守る)
  if (!sealed && (seq !== null || prevHash !== null || hash !== null))
    throw new RowShapeError("audit_events has a partial seal");
  return {
    id: AuditRecordId.of(num(r, "id")),
    tenantId: TenantId.of(str(r, "tenant_id")),
    occurredAt: ts(r, "occurred_at"),
    actorUserId: actor === null ? null : UserId.of(actor),
    action: AuditAction.of(str(r, "action")),
    subject: AuditSubject.of(str(r, "subject")),
    data: AuditData.of(json(r, "data")),
    seal: sealed ? { seq: ChainSequence.of(seq), prevHash: Sha256Hex.of(prevHash), hash: Sha256Hex.of(hash) } : null,
  };
};

/* ---------- 作業単位 ---------- */

type Staged = { tenantId: string; prepare: () => Promise<SqlStatement[]> };
export type SqlUnitOfWorkOptions = { personnelCipher?: PersonnelCipher };

export function createSqlUnitOfWorkFactory(
  db: SqlExecutor,
  options: SqlUnitOfWorkOptions = {},
): AttendanceUnitOfWorkFactory {
  return { begin: () => createUnitOfWork(db, options) };
}

function createUnitOfWork(db: SqlExecutor, options: SqlUnitOfWorkOptions): AttendanceUnitOfWork {
  let staged: Staged[] = [];
  const stage = (tenantId: TenantId, sql: string, params: readonly SqlValue[], expectChanges?: number) => {
    staged.push({
      tenantId: tenantId.value,
      prepare: async () => [expectChanges === undefined ? { sql, params } : { sql, params, expectChanges }],
    });
  };
  const defer: Defer = (tenantId, prepare) => {
    staged.push({ tenantId: tenantId.value, prepare });
  };
  const context = { db, stage, defer };
  const scope = (tenantId: TenantId) => ({ tenantId: tenantId.value });

  const tenants: TenantRepository = {
    async count() {
      const [r] = await db.read(null, "SELECT COUNT(*) AS n FROM tenants", []);
      return r ? num(r, "n") : 0;
    },
    async listAll() {
      return (await db.read(null, "SELECT * FROM tenants ORDER BY created_at, id", [])).map(toTenant);
    },
    async findById(id) {
      const [r] = await db.read(null, "SELECT * FROM tenants WHERE id = ?", [id.value]);
      return r ? toTenant(r) : null;
    },
    addFirst(t) {
      stage(t.id, "INSERT INTO tenants (id, name, enterprise_size, created_at) VALUES (?, ?, ?, ?)", [
        t.id.value,
        t.name.value,
        t.size.value,
        t.createdAt.value,
      ]);
      // setup_lock は1行しか入らない表(主キーが 1 に固定)。初期登録が同時に走っても、一意制約で一方だけが確定する。
      // NOT EXISTS の確認では、PostgreSQL の READ COMMITTED で同時実行を防げない。外部キーのためテナントの後に置く
      stage(t.id, "INSERT INTO data_revisions (tenant_id, version) VALUES (?, 1)", [t.id.value]);
      stage(t.id, "INSERT INTO setup_lock (id, tenant_id) VALUES (1, ?)", [t.id.value]);
    },
  };

  const employees: EmployeeRepository = {
    async findById(tenantId, id) {
      const [r] = await db.read(scope(tenantId), "SELECT * FROM employees WHERE tenant_id = ? AND id = ?", [
        tenantId.value,
        id.value,
      ]);
      return r ? toEmployee(r) : null;
    },
    async listByTenant(tenantId) {
      return (
        await db.read(scope(tenantId), "SELECT * FROM employees WHERE tenant_id = ? ORDER BY employee_code, id", [
          tenantId.value,
        ])
      ).map(toEmployee);
    },
    add(e) {
      stage(
        e.tenantId,
        "INSERT INTO employees (id, tenant_id, employee_code, name, name_kana, hire_date, retire_date, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          e.id.value,
          e.tenantId.value,
          e.code.value,
          e.name.value,
          e.nameKana?.value ?? null,
          e.hireDate.value,
          e.retireDate?.value ?? null,
          e.version.value,
          e.createdAt.value,
          e.updatedAt.value,
        ],
      );
    },
    update(e) {
      stage(
        e.tenantId,
        "UPDATE employees SET employee_code = ?, name = ?, name_kana = ?, hire_date = ?, retire_date = ?, version = ?, updated_at = ? WHERE tenant_id = ? AND id = ? AND version = ?",
        [
          e.code.value,
          e.name.value,
          e.nameKana?.value ?? null,
          e.hireDate.value,
          e.retireDate?.value ?? null,
          e.version.next().value,
          e.updatedAt.value,
          e.tenantId.value,
          e.id.value,
          e.version.value,
        ],
        1,
      );
    },
  };

  const memberships: MembershipRepository = {
    async listByUser(userId) {
      return (
        await db.read(null, "SELECT * FROM memberships WHERE user_id = ? ORDER BY created_at, id", [userId.value])
      ).map(toMembership);
    },
    async listByTenant(tenantId) {
      return (
        await db.read(scope(tenantId), "SELECT * FROM memberships WHERE tenant_id = ? ORDER BY created_at, id", [
          tenantId.value,
        ])
      ).map(toMembership);
    },
    update(m) {
      stage(
        m.tenantId,
        "UPDATE memberships SET roles = ?, suspended_at = ?, employee_id = ?, version = ? WHERE tenant_id = ? AND id = ? AND version = ?",
        [
          JSON.stringify(m.roles),
          m.suspendedAt?.value ?? null,
          m.employeeId?.value ?? null,
          m.version.next().value,
          m.tenantId.value,
          m.id.value,
          m.version.value,
        ],
        1,
      );
    },
    add(m) {
      stage(
        m.tenantId,
        "INSERT INTO memberships (id, tenant_id, user_id, kind, employee_id, roles, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [
          m.id.value,
          m.tenantId.value,
          m.userId.value,
          m.kind.value,
          m.employeeId?.value ?? null,
          JSON.stringify(m.roles),
          m.createdAt.value,
        ],
      );
    },
  };

  const invitations: InvitationRepository = {
    async findByTokenHash(tokenHash) {
      const [r] = await db.read(null, "SELECT * FROM invitations WHERE token_hash = ?", [tokenHash.value]);
      return r ? toInvitation(r) : null;
    },
    async hasPendingEmployee(t, e, at) {
      return (
        (
          await db.read(
            scope(t),
            "SELECT id FROM invitations WHERE tenant_id = ? AND employee_id = ? AND accepted_at IS NULL AND expires_at > ?",
            [t.value, e.value, at.value],
          )
        ).length > 0
      );
    },
    async hasPendingFor(email, now) {
      const rows = await db.read(
        null,
        "SELECT id FROM invitations WHERE email = ? AND accepted_at IS NULL AND expires_at > ?",
        [email.value, now.value],
      );
      return rows.length > 0;
    },
    add(i) {
      stage(
        i.tenantId,
        "INSERT INTO invitations (id, tenant_id, email, kind, employee_id, roles, token_hash, expires_at, accepted_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          i.id.value,
          i.tenantId.value,
          i.email.value,
          i.kind.value,
          i.employeeId?.value ?? null,
          JSON.stringify(i.roles),
          i.tokenHash.value,
          i.expiresAt.value,
          i.acceptedAt?.value ?? null,
          i.createdAt.value,
        ],
      );
    },
    saveAcceptance(i) {
      if (i.acceptedAt === null) throw new Error("the invitation is not accepted");
      stage(
        i.tenantId,
        "UPDATE invitations SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL",
        [i.acceptedAt.value, i.id.value],
        1,
      );
    },
  };

  const audit: AuditRepository = {
    startChain(tenantId) {
      stage(tenantId, "INSERT INTO audit_heads (tenant_id, seq, hash) VALUES (?, 0, ?)", [
        tenantId.value,
        Sha256Hex.GENESIS.value,
      ]);
    },
    append(r) {
      stageWebhookEvents(context, r);
      stage(
        r.tenantId,
        "INSERT INTO audit_events (tenant_id, occurred_at, actor_user_id, action, subject, data) VALUES (?, ?, ?, ?, ?, ?)",
        [
          r.tenantId.value,
          r.occurredAt.value,
          r.actorUserId?.value ?? null,
          r.action.value,
          r.subject.value,
          JSON.stringify(r.data),
        ],
      );
    },
    async readHead(tenantId) {
      const [r] = await db.read(scope(tenantId), "SELECT seq, hash FROM audit_heads WHERE tenant_id = ?", [
        tenantId.value,
      ]);
      return r ? { seq: ChainSequence.of(num(r, "seq")), hash: Sha256Hex.of(str(r, "hash")) } : null;
    },
    async listUnsealed(tenantId, limit) {
      return (
        await db.read(
          scope(tenantId),
          "SELECT * FROM audit_events WHERE tenant_id = ? AND hash IS NULL ORDER BY id LIMIT ?",
          [tenantId.value, limit],
        )
      ).map(toAuditRecord);
    },
    async listSealedAfter(tenantId, after, limit) {
      if (!Number.isSafeInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100)
        throw new ValidationError("invalid_audit_archive_page");
      return (
        await db.read(
          scope(tenantId),
          "SELECT * FROM audit_events WHERE tenant_id=? AND hash IS NOT NULL AND seq>? ORDER BY seq LIMIT ?",
          [tenantId.value, after, limit],
        )
      ).map(toAuditRecord);
    },
    async listPage(tenantId, after, limit) {
      return (
        await db.read(
          scope(tenantId),
          "SELECT * FROM audit_events WHERE tenant_id = ? AND id > ? ORDER BY id LIMIT ?",
          [tenantId.value, after, limit],
        )
      ).map(toAuditRecord);
    },
    async latestForSubject(tenantId, subject, actions) {
      if (!actions.length || actions.length > 10) throw new Error("invalid_audit_actions");
      const [row] = await db.read(
        scope(tenantId),
        `SELECT * FROM audit_events WHERE tenant_id = ? AND subject = ? AND action IN (${actions.map(() => "?").join(",")}) ORDER BY id DESC LIMIT 1`,
        [tenantId.value, subject.value, ...actions.map((a) => a.value)],
      );
      return row ? toAuditRecord(row) : null;
    },
    async listSealed(tenantId) {
      return (
        await db.read(
          scope(tenantId),
          "SELECT * FROM audit_events WHERE tenant_id = ? AND hash IS NOT NULL ORDER BY seq",
          [tenantId.value],
        )
      ).map(toAuditRecord);
    },
    async countUnsealed(tenantId) {
      const [r] = await db.read(
        scope(tenantId),
        "SELECT COUNT(*) AS n FROM audit_events WHERE tenant_id = ? AND hash IS NULL",
        [tenantId.value],
      );
      return r ? num(r, "n") : 0;
    },
    seal(tenantId, recordId, seal) {
      stage(
        tenantId,
        "UPDATE audit_events SET seq = ?, prev_hash = ?, hash = ? WHERE tenant_id = ? AND id = ? AND hash IS NULL",
        [seal.seq.value, seal.prevHash.value, seal.hash.value, tenantId.value, recordId.value],
        1,
      );
    },
    advanceHead(tenantId, from, to) {
      stage(
        tenantId,
        "UPDATE audit_heads SET seq = ?, hash = ? WHERE tenant_id = ? AND seq = ? AND hash = ?",
        [to.seq.value, to.hash.value, tenantId.value, from.seq.value, from.hash.value],
        1,
      );
    },
  };

  return {
    integrations: integrationRepository(context),
    revision: {
      async read(t) {
        const [r] = await db.read(scope(t), "SELECT version FROM data_revisions WHERE tenant_id = ?", [t.value]);
        return r ? num(r, "version") : 0;
      },
      expect(t, revision) {
        if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("invalid data revision");
        stage(
          t,
          "UPDATE data_revisions SET version = version WHERE tenant_id = ? AND version = ?",
          [t.value, revision],
          1,
        );
      },
    },
    idempotency: idempotencyRepository(context),
    ...platformRepositories(context, options.personnelCipher),
    ...attendanceRepositories(context, options.personnelCipher),
    tenants,
    employees,
    memberships,
    invitations,
    audit,
    async commit() {
      const ops = staged;
      staged = [];
      if (ops.length === 0) return;
      const tenantIds = new Set(ops.map((o) => o.tenantId));
      // PostgreSQL の RLS の文脈は1つのテナントにしか設定できない。集約の変更は1つのテナントに閉じる
      if (tenantIds.size !== 1) throw new Error("a unit of work must change the data of exactly one tenant");
      const [tenantId] = tenantIds;
      const statements: SqlStatement[] = [];
      for (const op of ops) statements.push(...(await op.prepare()));
      // 既存テナントの直接fixture/移行データも安全に取り込める。
      statements.unshift({
        sql: "INSERT INTO data_revisions (tenant_id, version) SELECT id, 1 FROM tenants WHERE id = ? ON CONFLICT (tenant_id) DO NOTHING",
        params: [tenantId!],
      });
      const business = statements.some((op) =>
        /^(INSERT INTO|UPDATE|DELETE FROM) (?!audit_events\b|audit_heads\b|data_revisions\b|integration_\w+\b|webhook_\w+\b)/i.test(
          op.sql,
        ),
      );
      if (business)
        statements.push({
          sql: "UPDATE data_revisions SET version = version + 1 WHERE tenant_id = ?",
          params: [tenantId!],
          expectChanges: 1,
        });
      await db.commit({ tenantId: tenantId! }, statements);
    },
  };
}
