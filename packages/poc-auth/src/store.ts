import { type Executor, ConflictError } from "@kumibase/poc-db/core";

import type { Invitation, Membership, PlatformStore } from "./ports.ts";

/**
 * 共通基盤の保存を、DB の PoC の実行部(前提条件つきの書き込みの組)で実装する。
 * 認証の表(Better Auth)とは別の表で、Better Auth のユーザーは user_id で参照するだけ。
 *
 * テナントをまたいで読む必要がある操作(招待の検索・自分の所属の一覧)は、テナントの文脈を持たない
 * 共通基盤の識別の操作として扱う。PoC では Executor のテナント引数に、照会用の値を渡している。
 */
export function executorStore(exec: Executor, lookupTenant: (hint?: string) => string): PlatformStore {
  const parse = (r: Record<string, unknown>): Invitation => ({
    id: String(r.id),
    tenantId: String(r.tenant_id),
    email: String(r.email),
    kind: r.kind as Invitation["kind"],
    employeeId: (r.employee_id as string | null) ?? null,
    roles: JSON.parse(String(r.roles)) as string[],
    expiresAt: Number(r.expires_at),
  });
  return {
    async hasPendingInvitation(email, now) {
      const rows = await exec.read(lookupTenant(), {
        sql: "SELECT id FROM invitations WHERE lower(email) = lower(?) AND accepted_at IS NULL AND expires_at > ?",
        params: [email, now],
      });
      return rows.length > 0;
    },
    async findPendingInvitationByTokenHash(tokenHash, now) {
      const rows = await exec.read(lookupTenant(), {
        sql: "SELECT * FROM invitations WHERE token_hash = ? AND accepted_at IS NULL AND expires_at > ?",
        params: [tokenHash, now],
      });
      return rows[0] ? parse(rows[0]) : null;
    },
    async acceptInvitation(inv, userId, now) {
      const kind = inv.kind === "bootstrap_admin" ? "employee" : inv.kind;
      await exec.commit(inv.tenantId, [
        {
          sql: "UPDATE invitations SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL",
          params: [now, inv.id],
          expectChanges: 1,
        },
        {
          sql: "INSERT INTO memberships (id, tenant_id, user_id, kind, employee_id, roles) VALUES (?, ?, ?, ?, ?, ?)",
          params: [crypto.randomUUID(), inv.tenantId, userId, kind, inv.employeeId, JSON.stringify(inv.roles)],
        },
      ]);
    },
    async createInvitation(input) {
      const id = crypto.randomUUID();
      await exec.commit(input.tenantId, [
        {
          sql: "INSERT INTO invitations (id, tenant_id, email, kind, employee_id, roles, token_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          params: [
            id,
            input.tenantId,
            input.email,
            input.kind,
            input.employeeId,
            JSON.stringify(input.roles),
            input.tokenHash,
            input.expiresAt,
          ],
        },
      ]);
      return id;
    },
    async membershipsOf(userId) {
      const rows = await exec.read(lookupTenant(), {
        sql: "SELECT * FROM memberships WHERE user_id = ? ORDER BY tenant_id",
        params: [userId],
      });
      return rows.map((r): Membership => ({
        tenantId: String(r.tenant_id),
        userId: String(r.user_id),
        kind: r.kind as Membership["kind"],
        employeeId: (r.employee_id as string | null) ?? null,
        roles: JSON.parse(String(r.roles)) as string[],
      }));
    },
    async employeesOf(tenantId) {
      return exec.read<{ id: string; name: string }>(tenantId, {
        sql: "SELECT id, name FROM employees WHERE tenant_id = ? ORDER BY id",
        params: [tenantId],
      });
    },
  };
}

export { ConflictError };
