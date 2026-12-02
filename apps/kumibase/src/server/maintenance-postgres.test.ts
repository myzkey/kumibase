import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { pgExecutor } from "@kumibase/db-postgres";
import { createSqlUnitOfWorkFactory } from "@kumibase/db-sql";
import pg from "pg";
import { expect, it } from "vitest";

import { findPgBin, startPgTestCluster } from "../../../../packages/db-postgres/src/test-setup.ts";
import { seedMaintenanceAgreement } from "./maintenance-agreement-fixture.ts";
import { maintenance } from "./maintenance.ts";

const bin = findPgBin();
it.skipIf(!bin)(
  "PostgreSQLのnative backupを空DBへ復元して原本とRLSを保つ",
  async () => {
    const cluster = await startPgTestCluster(bin!),
      dir = mkdtempSync(join(tmpdir(), "kumibase-pg-backup-")),
      file = join(dir, "backup.dump"),
      tenant = crypto.randomUUID();
    const source = new URL(`postgres://postgres@localhost:${cluster.superPool.options.port}/kumibase`);
    source.searchParams.set("host", String(cluster.superPool.options.host));
    const target = new URL(source);
    target.pathname = "/kumibase_restored";
    let restored: pg.Pool | undefined;
    try {
      await cluster.superPool.query(
        "INSERT INTO tenants (id,name,enterprise_size,created_at) VALUES ($1,'original','sme',100)",
        [tenant],
      );
      await cluster.superPool.query("INSERT INTO audit_heads (tenant_id,seq,hash) VALUES ($1,0,$2)", [
        tenant,
        "0".repeat(64),
      ]);
      const agreement = await seedMaintenanceAgreement(pgExecutor(cluster.superPool), tenant);
      await maintenance("backup", source.href, file, { pgBin: bin! });
      expect(statSync(file).mode & 0o777).toBe(0o600);
      await cluster.superPool.query("UPDATE tenants SET name='later'");
      await cluster.superPool.query("CREATE DATABASE kumibase_restored");
      await maintenance("restore", target.href, file, { pgBin: bin! });
      restored = new pg.Pool({ connectionString: target.href, max: 1 });
      expect((await restored.query("SELECT name FROM tenants")).rows).toEqual([{ name: "original" }]);
      expect(
        (
          await createSqlUnitOfWorkFactory(pgExecutor(restored))
            .begin()
            .agreementConditions.history(agreement.tenant, agreement.agreementId)
        ).map((record) => record.toJSON()),
      ).toEqual(agreement.records.map((record) => record.toJSON()));
      await expect(restored.query("DELETE FROM agreement_conditions")).rejects.toThrow(
        "agreement_conditions_append_only",
      );
      expect(
        (
          await restored.query(
            "SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname='closing_results'",
          )
        ).rows,
      ).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }]);
      await maintenance("audit-verify", target.href);
      await expect(maintenance("restore", target.href, file, { pgBin: bin! })).rejects.toThrow(
        "restore_target_must_be_empty",
      );
    } finally {
      await restored?.end();
      await cluster.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  },
  60_000,
);
