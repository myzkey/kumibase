import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DATABASE_SCHEMA_VERSION } from "@kumibase/db-sql";
import pg from "pg";
import { expect, it } from "vitest";

import { grantAppRole, MIGRATIONS_FOLDER, migratePostgres } from "./index.ts";
import { findPgBin, startPgTestCluster } from "./test-setup.ts";

const bin = findPgBin();
it.skipIf(!bin)(
  "PostgreSQL: 既存のデータ・監査保護・RLS を残して移行し、権限を更新できる",
  async () => {
    const cluster = await startPgTestCluster(bin!),
      folder = mkdtempSync(join(tmpdir(), "kumibase-pg-legacy-"));
    const owner = new pg.Pool({ ...cluster.superPool.options, database: "kumibase_upgrade", user: "kumibase_owner" }),
      admin = new pg.Pool({ ...cluster.superPool.options, database: "kumibase_upgrade" });
    try {
      await cluster.superPool.query("CREATE DATABASE kumibase_upgrade OWNER kumibase_owner");
      const journal = JSON.parse(readFileSync(join(MIGRATIONS_FOLDER, "meta/_journal.json"), "utf8")) as {
        entries: { idx: number }[];
      };
      mkdirSync(join(folder, "meta"));
      writeFileSync(
        join(folder, "meta/_journal.json"),
        JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.idx < 2) }),
      );
      for (const file of ["0000_init.sql", "0001_audit_and_rls.sql"])
        copyFileSync(join(MIGRATIONS_FOLDER, file), join(folder, file));
      await migratePostgres(owner, folder);
      const tenant = crypto.randomUUID(),
        employee = crypto.randomUUID();
      await admin.query("INSERT INTO tenants (id,name,enterprise_size,created_at) VALUES ($1,'既存会社','sme',100)", [
        tenant,
      ]);
      await admin.query(
        "INSERT INTO employees (id,tenant_id,employee_code,name,hire_date,version,created_at,updated_at) VALUES ($1,$2,'E1','既存従業員','2026-04-01',1,100,100)",
        [employee, tenant],
      );
      await admin.query(
        "INSERT INTO audit_events (tenant_id,occurred_at,action,subject,data) VALUES ($1,100,'employee.register',$2,'{}')",
        [tenant, `employee:${employee}`],
      );
      await migratePostgres(owner);
      await grantAppRole(owner, "kumibase_app");
      await migratePostgres(owner);
      expect((await admin.query("SELECT name FROM employees WHERE id = $1", [employee])).rows).toEqual([
        { name: "既存従業員" },
      ]);
      expect((await admin.query("SELECT count(*)::int AS n FROM audit_events")).rows).toEqual([{ n: 1 }]);
      await expect(admin.query("UPDATE audit_events SET action = 'employee.update'")).rejects.toThrow(/append.only/);
      expect((await owner.query("SELECT * FROM employees")).rows).toEqual([]);
    } finally {
      await Promise.all([owner.end(), admin.end()]);
      await cluster.stop();
      rmSync(folder, { recursive: true, force: true });
    }
  },
  60_000,
);

it.skipIf(!bin)(
  "PostgreSQL: schema12→最新でも旧36条件はnullを保ち追記権限だけを与える",
  async () => {
    const cluster = await startPgTestCluster(bin!),
      folder = mkdtempSync(join(tmpdir(), "kumibase-pg-conditions-"));
    const owner = new pg.Pool({
        ...cluster.superPool.options,
        database: "kumibase_conditions_upgrade",
        user: "kumibase_owner",
      }),
      admin = new pg.Pool({ ...cluster.superPool.options, database: "kumibase_conditions_upgrade" });
    try {
      await cluster.superPool.query("CREATE DATABASE kumibase_conditions_upgrade OWNER kumibase_owner");
      const journal = JSON.parse(readFileSync(join(MIGRATIONS_FOLDER, "meta/_journal.json"), "utf8")) as {
        entries: { idx: number; tag: string }[];
      };
      const old = { ...journal, entries: journal.entries.filter((e) => e.idx < 13) };
      mkdirSync(join(folder, "meta"));
      writeFileSync(join(folder, "meta/_journal.json"), JSON.stringify(old));
      for (const e of old.entries) copyFileSync(join(MIGRATIONS_FOLDER, `${e.tag}.sql`), join(folder, `${e.tag}.sql`));
      await migratePostgres(owner, folder);
      const tenant = crypto.randomUUID(),
        workplace = crypto.randomUUID(),
        agreement = crypto.randomUUID();
      await admin.query("INSERT INTO tenants(id,name,enterprise_size,created_at) VALUES ($1,'旧会社','sme',100)", [
        tenant,
      ]);
      await admin.query(
        "INSERT INTO workplaces(id,tenant_id,name,special_measure,timezone,version,created_at,updated_at) VALUES ($1,$2,'本社',0,'Asia/Tokyo',1,100,100)",
        [workplace, tenant],
      );
      await admin.query(
        "INSERT INTO agreements36(id,tenant_id,workplace_id,period_start,general_monthly,general_annual,yearly_variable,version,created_at,updated_at) VALUES ($1,$2,$3,'2026-04-01',162000,1296000,0,1,100,100)",
        [agreement, tenant, workplace],
      );
      expect((await admin.query("SELECT version FROM schema_version WHERE id=1")).rows).toEqual([{ version: 12 }]);
      await migratePostgres(owner);
      await grantAppRole(owner, "kumibase_app");
      expect((await admin.query("SELECT version FROM schema_version WHERE id=1")).rows).toEqual([
        { version: DATABASE_SCHEMA_VERSION },
      ]);
      expect((await admin.query("SELECT id FROM agreements36")).rows).toEqual([{ id: agreement }]);
      expect((await admin.query("SELECT * FROM agreement_conditions")).rows).toEqual([]);
      expect((await owner.query("SELECT * FROM agreement_conditions")).rows).toEqual([]);
      expect(
        (
          await admin.query(
            "SELECT privilege_type FROM information_schema.table_privileges WHERE grantee='kumibase_app' AND table_name='agreement_conditions' ORDER BY privilege_type",
          )
        ).rows,
      ).toEqual([{ privilege_type: "INSERT" }, { privilege_type: "SELECT" }]);
    } finally {
      await Promise.all([owner.end(), admin.end()]);
      await cluster.stop();
      rmSync(folder, { recursive: true, force: true });
    }
  },
  60_000,
);
