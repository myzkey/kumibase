import { ConflictError } from "@kumibase/platform-domain";

import type { SqlExecutor, SqlStatement, TenantScope } from "./executor.ts";

const IDENTITY_READS = new Set([
  "SELECT COUNT(*) AS n FROM tenants",
  "SELECT * FROM tenants ORDER BY created_at, id",
  "SELECT * FROM tenants WHERE id = ?",
  "SELECT * FROM memberships WHERE user_id = ? ORDER BY created_at, id",
  "SELECT * FROM invitations WHERE token_hash = ?",
  "SELECT id FROM invitations WHERE email = ? AND accepted_at IS NULL AND expires_at > ?",
]);

/** 構成rootで単一テナントの配布へだけ適用。識別・初期登録のnull scopeは別境界。 */
export function singleTenantExecutor(db: SqlExecutor): SqlExecutor {
  const check = async (scope: TenantScope, bootstrap: readonly SqlStatement[] = []) => {
    const rows = await db.read(null, "SELECT id FROM tenants", []);
    if (rows.length === 1 && rows[0]?.id === scope.tenantId) return;
    if (
      rows.length === 0 &&
      bootstrap.some((s) => s.sql.startsWith("INSERT INTO tenants ") && s.params[0] === scope.tenantId) &&
      bootstrap.some((s) => s.sql.startsWith("INSERT INTO setup_lock "))
    )
      return;
    throw new ConflictError("single_tenant_scope_mismatch");
  };
  return {
    async read(scope, sql, params) {
      if (scope && db.readSingleTenant) return db.readSingleTenant(scope, sql, params);
      if (scope) await check(scope);
      else if (!IDENTITY_READS.has(sql.trim().replace(/\s+/g, " "))) throw new ConflictError("tenant_scope_required");
      return db.read(scope, sql, params);
    },
    async commit(scope, statements) {
      await check(scope, statements);
      await db.commit(scope, statements);
    },
  };
}
