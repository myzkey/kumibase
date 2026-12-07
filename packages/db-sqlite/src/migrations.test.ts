import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DATABASE_SCHEMA_VERSION } from "@kumibase/db-sql";
import { Miniflare } from "miniflare";
import { expect, it } from "vitest";

import { MIGRATIONS_FOLDER, openSqlite, readMigrationStatements } from "./node.ts";

function legacyFolder(before = 2): string {
  const folder = mkdtempSync(join(tmpdir(), "kumibase-legacy-"));
  const journal = JSON.parse(readFileSync(join(MIGRATIONS_FOLDER, "meta/_journal.json"), "utf8")) as {
    entries: { idx: number; tag: string }[];
  };
  const old = { ...journal, entries: journal.entries.filter((e) => e.idx < before) };
  mkdirSync(join(folder, "meta"));
  writeFileSync(join(folder, "meta/_journal.json"), JSON.stringify(old));
  for (const file of old.entries.map((e) => `${e.tag}.sql`))
    copyFileSync(join(MIGRATIONS_FOLDER, file), join(folder, file));
  return folder;
}
const tenant = crypto.randomUUID(),
  employee = crypto.randomUUID();
const seed = [
  {
    sql: "INSERT INTO tenants (id,name,enterprise_size,created_at) VALUES (?, '既存会社', 'sme',100)",
    params: [tenant],
  },
  {
    sql: "INSERT INTO employees (id,tenant_id,employee_code,name,hire_date,version,created_at,updated_at) VALUES (?,?,'E1','既存従業員','2026-04-01',1,100,100)",
    params: [employee, tenant],
  },
  {
    sql: "INSERT INTO audit_events (tenant_id,occurred_at,action,subject,data) VALUES (?,100,'employee.register',?,'{}')",
    params: [tenant, `employee:${employee}`],
  },
];
it("SQLite: 0.2 のデータと監査保護を残して移行し、再実行しても重複適用しない", () => {
  const folder = legacyFolder(),
    sqlite = openSqlite(":memory:");
  try {
    sqlite.migrate(folder);
    for (const op of seed) sqlite.client.prepare(op.sql).run(...op.params);
    sqlite.migrate();
    sqlite.migrate();
    expect(sqlite.client.prepare("SELECT name FROM employees WHERE id = ?").get(employee)).toEqual({
      name: "既存従業員",
    });
    expect(sqlite.client.prepare("SELECT count(*) AS n FROM audit_events").get()).toEqual({ n: 1 });
    expect(() => sqlite.client.prepare("UPDATE audit_events SET action = 'employee.update'").run()).toThrow(
      /append.only/,
    );
    expect(sqlite.client.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally {
    sqlite.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
// D1初期化で全migrationを実行するため、全体の並行実行でもDDL検証を完了できる上限を設ける。
it("D1: 既存の従業員・監査記録を残して同じ追加マイグレーションを適用する", async () => {
  const folder = legacyFolder(),
    mf = new Miniflare({
      modules: true,
      script: "export default {fetch(){return new Response('')}}",
      d1Databases: ["DB"],
    });
  try {
    const db = await mf.getD1Database("DB"),
      legacy = readMigrationStatements(folder);
    for (const sql of legacy) await db.prepare(sql).run();
    for (const op of seed)
      await db
        .prepare(op.sql)
        .bind(...op.params)
        .run();
    for (const sql of readMigrationStatements().slice(legacy.length)) await db.prepare(sql).run();
    expect((await db.prepare("SELECT name FROM employees WHERE id = ?").bind(employee).all()).results).toEqual([
      { name: "既存従業員" },
    ]);
    expect((await db.prepare("SELECT count(*) AS n FROM audit_events").all()).results).toEqual([{ n: 1 }]);
    await expect(db.prepare("UPDATE audit_events SET action = 'employee.update'").run()).rejects.toThrow(/append.only/);
    expect((await db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
  } finally {
    await mf.dispose();
    rmSync(folder, { recursive: true, force: true });
  }
}, 30_000);

const agreementSeed = () => {
  const workplace = crypto.randomUUID(),
    agreement = crypto.randomUUID(),
    finding = crypto.randomUUID();
  return {
    agreement,
    finding,
    ops: [
      ...seed.slice(0, 2),
      {
        sql: "INSERT INTO workplaces(id,tenant_id,name,special_measure,timezone,version,created_at,updated_at) VALUES (?,?,'本社',0,'Asia/Tokyo',1,100,100)",
        params: [workplace, tenant],
      },
      {
        sql: "INSERT INTO agreements36(id,tenant_id,workplace_id,period_start,general_monthly,general_annual,special_monthly,special_annual,special_max_months,yearly_variable,version,created_at,updated_at) VALUES (?,?,?,'2026-04-01',162000,1296000,288000,2592000,6,0,1,100,100)",
        params: [agreement, tenant, workplace],
      },
      {
        sql: "INSERT INTO agreement36_findings(id,tenant_id,agreement_id,employee_id,period_start,code,severity,detected_at) VALUES (?,?,?,?,'2026-04-01','approaching_monthly','warning',100)",
        params: [finding, tenant, agreement, employee],
      },
    ],
  };
};
it("SQLite: 36協定の親表を再構築しても既存の判定記録と外部キーを失わない", () => {
  const folder = legacyFolder(10),
    db = openSqlite(":memory:"),
    f = agreementSeed();
  try {
    db.migrate(folder);
    for (const op of f.ops) db.client.prepare(op.sql).run(...op.params);
    db.migrate();
    expect(db.client.prepare("SELECT id FROM agreement36_findings").all()).toEqual([{ id: f.finding }]);
    expect(db.client.pragma("foreign_key_check")).toEqual([]);
    expect(() =>
      db.client.prepare("UPDATE agreements36 SET special_max_months=0 WHERE id=?").run(f.agreement),
    ).not.toThrow();
  } finally {
    db.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
// D1初期化で全migrationを実行するため、全体の並行実行でもDDL検証を完了できる上限を設ける。
it("D1: 子行を同一migration batchで退避して36協定の判定履歴を保持する", async () => {
  const folder = legacyFolder(10),
    mf = new Miniflare({
      modules: true,
      script: "export default{fetch(){return new Response('')}}",
      d1Databases: ["DB"],
    }),
    f = agreementSeed();
  try {
    const db = await mf.getD1Database("DB");
    const previous = readMigrationStatements(folder);
    for (const sql of previous) await db.prepare(sql).run();
    for (const op of f.ops)
      await db
        .prepare(op.sql)
        .bind(...op.params)
        .run();
    await db.batch(
      readMigrationStatements()
        .slice(previous.length)
        .map((sql) => db.prepare(sql)),
    );
    expect((await db.prepare("SELECT id FROM agreement36_findings").all()).results).toEqual([{ id: f.finding }]);
    expect((await db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
    await db.prepare("UPDATE agreements36 SET special_max_months=0 WHERE id=?").bind(f.agreement).run();
  } finally {
    await mf.dispose();
    rmSync(folder, { recursive: true, force: true });
  }
}, 30_000);

it("SQLite: schema12から最新へ36協定を保持して移行し、旧条件を推測しない", () => {
  const folder = legacyFolder(13),
    db = openSqlite(":memory:"),
    f = agreementSeed();
  try {
    db.migrate(folder);
    for (const op of f.ops) db.client.prepare(op.sql).run(...op.params);
    expect(db.client.prepare("SELECT version FROM schema_version WHERE id=1").get()).toEqual({ version: 12 });
    db.migrate();
    db.migrate();
    expect(db.client.prepare("SELECT version FROM schema_version WHERE id=1").get()).toEqual({
      version: DATABASE_SCHEMA_VERSION,
    });
    expect(db.client.prepare("SELECT id FROM agreements36").all()).toEqual([{ id: f.agreement }]);
    expect(db.client.prepare("SELECT * FROM agreement_conditions").all()).toEqual([]);
    expect(db.client.prepare("SELECT id FROM agreement36_findings").all()).toEqual([{ id: f.finding }]);
    expect(db.client.pragma("foreign_key_check")).toEqual([]);
  } finally {
    db.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
it("D1: schema12から最新のmigration batchでも36協定原本と未設定を保持する", async () => {
  const folder = legacyFolder(13),
    mf = new Miniflare({
      modules: true,
      script: "export default {fetch(){return new Response('')}}",
      d1Databases: ["DB"],
    }),
    f = agreementSeed();
  try {
    const db = await mf.getD1Database("DB"),
      old = readMigrationStatements(folder);
    for (const sql of old) await db.prepare(sql).run();
    for (const op of f.ops)
      await db
        .prepare(op.sql)
        .bind(...op.params)
        .run();
    expect((await db.prepare("SELECT version FROM schema_version WHERE id=1").all()).results).toEqual([
      { version: 12 },
    ]);
    await db.batch(
      readMigrationStatements()
        .slice(old.length)
        .map((sql) => db.prepare(sql)),
    );
    expect((await db.prepare("SELECT version FROM schema_version WHERE id=1").all()).results).toEqual([
      { version: DATABASE_SCHEMA_VERSION },
    ]);
    expect((await db.prepare("SELECT id FROM agreements36").all()).results).toEqual([{ id: f.agreement }]);
    expect((await db.prepare("SELECT * FROM agreement_conditions").all()).results).toEqual([]);
    expect((await db.prepare("SELECT id FROM agreement36_findings").all()).results).toEqual([{ id: f.finding }]);
    expect((await db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
  } finally {
    await mf.dispose();
    rmSync(folder, { recursive: true, force: true });
  }
}, 30_000);

it("SQLite: 個人フレックス条件は版を追記し、更新・削除・別会社の参照を拒否する", () => {
  const db = openSqlite(":memory:");
  const profileTenant = crypto.randomUUID(),
    other = crypto.randomUUID(),
    profileEmployee = crypto.randomUUID(),
    workplace = crypto.randomUUID(),
    user = crypto.randomUUID();
  try {
    db.migrate();
    const run = (sql: string, ...params: (string | number)[]) => db.client.prepare(sql).run(...params);
    run("INSERT INTO tenants(id,name,enterprise_size,created_at) VALUES (?,'Test','sme',100)", profileTenant);
    run("INSERT INTO tenants(id,name,enterprise_size,created_at) VALUES (?,'Other','sme',100)", other);
    run("INSERT INTO \"user\"(id,name,email,created_at,updated_at) VALUES (?,'HR','hr@example.test',100,100)", user);
    run(
      "INSERT INTO memberships(id,tenant_id,user_id,kind,employee_id,roles,created_at) VALUES (?,?,?,'external',NULL,'[\"admin\"]',100)",
      crypto.randomUUID(),
      profileTenant,
      user,
    );
    run(
      "INSERT INTO employees(id,tenant_id,employee_code,name,hire_date,version,created_at,updated_at) VALUES (?,?,'S1','Test','2026-04-01',1,100,100)",
      profileEmployee,
      profileTenant,
    );
    run(
      "INSERT INTO workplaces(id,tenant_id,name,timezone,special_measure,version,created_at,updated_at) VALUES (?,?,'Test','Asia/Tokyo',0,1,100,100)",
      workplace,
      profileTenant,
    );
    const sql =
      "INSERT INTO flex_period_conditions(tenant_id,employee_id,workplace_id,month,version,conditions,reviewed_by,reviewed_at) VALUES (?,?,?,'2026-04',?,'null',?,100)";
    run(sql, profileTenant, profileEmployee, workplace, 1, user);
    run(sql, profileTenant, profileEmployee, workplace, 2, user);
    expect(() => run(sql, profileTenant, profileEmployee, workplace, 2, user)).toThrow(/UNIQUE/);
    expect(() => run(sql, other, profileEmployee, workplace, 1, user)).toThrow(/FOREIGN KEY/);
    expect(() => run("UPDATE flex_period_conditions SET conditions='{}'")).toThrow(/immutable/);
    expect(() => run("DELETE FROM flex_period_conditions")).toThrow(/immutable/);
    expect(db.client.prepare("SELECT version FROM flex_period_conditions ORDER BY version").all()).toEqual([
      { version: 1 },
      { version: 2 },
    ]);
  } finally {
    db.close();
  }
});
