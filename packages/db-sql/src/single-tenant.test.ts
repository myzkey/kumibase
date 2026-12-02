import { expect, it } from "vitest";

import type { SqlExecutor } from "./executor.ts";
import { singleTenantExecutor } from "./single-tenant.ts";

it("単一テナントは異なるscopeをSQL実行前に拒否し、bootstrapを限定する", async () => {
  let tenants: string[] = [],
    queries = 0,
    commits = 0;
  const raw: SqlExecutor = {
    async read(_scope, sql) {
      if (sql === "SELECT id FROM tenants") return tenants.map((id) => ({ id }));
      queries++;
      return [];
    },
    async commit() {
      commits++;
    },
  };
  const db = singleTenantExecutor(raw);
  await expect(db.read({ tenantId: "other" }, "SELECT * FROM employees", [])).rejects.toMatchObject({
    code: "single_tenant_scope_mismatch",
  });
  await expect(
    db.commit({ tenantId: "tenant" }, [{ sql: "INSERT INTO tenants (id) VALUES (?)", params: ["tenant"] }]),
  ).rejects.toThrow("single_tenant_scope_mismatch");
  await db.commit({ tenantId: "tenant" }, [
    { sql: "INSERT INTO tenants (id) VALUES (?)", params: ["tenant"] },
    { sql: "INSERT INTO setup_lock (id,tenant_id) VALUES (1,?)", params: ["tenant"] },
  ]);
  tenants = ["tenant"];
  await db.read({ tenantId: "tenant" }, "SELECT * FROM employees", []);
  await expect(db.read({ tenantId: "other" }, "SELECT * FROM employees", [])).rejects.toThrow(
    "single_tenant_scope_mismatch",
  );
  await expect(db.read(null, "SELECT * FROM employees", [])).rejects.toThrow("tenant_scope_required");
  tenants = ["tenant", "other"];
  await expect(db.read({ tenantId: "tenant" }, "SELECT * FROM employees", [])).rejects.toThrow(
    "single_tenant_scope_mismatch",
  );
  expect(queries).toBe(1);
  expect(commits).toBe(1);
});
