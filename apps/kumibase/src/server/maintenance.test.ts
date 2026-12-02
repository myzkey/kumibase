import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createSqlUnitOfWorkFactory } from "@kumibase/db-sql";
import { openSqlite } from "@kumibase/db-sqlite/node";
import { expect, it } from "vitest";

import { seedMaintenanceAgreement } from "./maintenance-agreement-fixture.ts";
import { maintenance } from "./maintenance.ts";

it("SQLiteの稼働中バックアップから空の宛先へ復元し、後続の変更と既存ファイルを混ぜない", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kumibase-maintenance-")),
    source = join(dir, "source.db"),
    backup = join(dir, "backup.db"),
    target = join(dir, "restore.db"),
    tenant = crypto.randomUUID();
  const db = openSqlite(source);
  db.migrate();
  try {
    db.client
      .prepare("INSERT INTO tenants (id,name,enterprise_size,created_at) VALUES (?,'original','sme',100)")
      .run(tenant);
    db.client.prepare("INSERT INTO audit_heads (tenant_id,seq,hash) VALUES (?,0,?)").run(tenant, "0".repeat(64));
    const agreement = await seedMaintenanceAgreement(db.executor, tenant);
    await maintenance("backup", `file:${source}`, backup);
    expect(statSync(backup).mode & 0o777).toBe(0o600);
    db.client.prepare("UPDATE tenants SET name='later'").run();
    await expect(maintenance("backup", `file:${source}`, backup)).rejects.toThrow(/EEXIST/);
    await maintenance("restore", `file:${target}`, backup);
    await maintenance("doctor", `file:${target}`);
    await maintenance("audit-verify", `file:${target}`);
    const restored = openSqlite(target);
    try {
      expect(restored.client.prepare("SELECT name FROM tenants").get()).toEqual({ name: "original" });
      expect(
        (
          await createSqlUnitOfWorkFactory(restored.executor)
            .begin()
            .agreementConditions.history(agreement.tenant, agreement.agreementId)
        ).map((record) => record.toJSON()),
      ).toEqual(agreement.records.map((record) => record.toJSON()));
      expect(() => restored.client.prepare("DELETE FROM agreement_conditions").run()).toThrow(
        "agreement_conditions_append_only",
      );
    } finally {
      restored.close();
    }
    await expect(maintenance("restore", `file:${target}`, backup)).rejects.toThrow(/must_not_exist/);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
it("古いアプリで未来のschemaを開くことを移行前に拒否する", () => {
  const db = openSqlite(":memory:");
  try {
    db.migrate();
    db.client.prepare("INSERT INTO __drizzle_migrations (hash,created_at) VALUES ('future',9999999999999)").run();
    expect(() => db.migrate()).toThrow("database_schema_newer_than_application");
  } finally {
    db.close();
  }
});
