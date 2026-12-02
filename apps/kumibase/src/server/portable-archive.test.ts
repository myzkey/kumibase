import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as A from "@kumibase/attendance-domain";
import { pgExecutor } from "@kumibase/db-postgres";
import { createPersonnelCipher, createSqlUnitOfWorkFactory } from "@kumibase/db-sql";
import { openSqlite } from "@kumibase/db-sqlite/node";
import { createJpRules } from "@kumibase/jp";
import * as P from "@kumibase/platform-domain";
import pg from "pg";
import { expect, it } from "vitest";

import { calculate } from "../../../../packages/attendance-engine/src/index.ts";
import { findPgBin, startPgTestCluster } from "../../../../packages/db-postgres/src/test-setup.ts";
import { exportPortable, importPortable } from "./portable-archive.ts";

const uuid = () => crypto.randomUUID(),
  at = P.Timestamp.of(Math.floor(Date.UTC(2026, 4, 1) / 1000));
const bin = findPgBin();
const importOptions = { personnelKey: Buffer.from(new Uint8Array(32).fill(7)).toString("base64url") };
async function sourceFixture(path: string) {
  const db = openSqlite(path);
  db.migrate();
  const cipher = await createPersonnelCipher(new Uint8Array(32).fill(7)),
    uow = createSqlUnitOfWorkFactory(db.executor, { personnelCipher: cipher }),
    tx = uow.begin();
  const t = P.Tenant.create({
      id: P.TenantId.of(uuid()),
      name: P.TenantName.of("archive tenant"),
      size: P.EnterpriseSize.of("sme"),
      createdAt: at,
    }),
    user = P.UserId.of(uuid());
  const e = P.Employee.register({
    id: P.EmployeeId.of(uuid()),
    tenantId: t.id,
    code: P.EmployeeCode.of("E1"),
    name: P.PersonName.of("portable-worker"),
    nameKana: null,
    hireDate: P.CalendarDate.of("2026-04-01"),
    now: at,
  });
  const w = P.Workplace.create({
    id: P.WorkplaceId.of(uuid()),
    tenantId: t.id,
    name: P.WorkplaceName.of("本社"),
    specialMeasure: false,
    timeZone: P.TimeZone.tokyo(),
    now: at,
  });
  const person = P.PersonnelRecord.create({ employeeId: e.id, tenantId: t.id, now: at });
  person.update({ birthDate: P.CalendarDate.of("1990-01-01"), address: P.PostalAddress.of("暗号化した住所") }, at);
  const punches = [
    P.Timestamp.of(Math.floor(Date.UTC(2026, 3, 1, 0) / 1000)),
    P.Timestamp.of(Math.floor(Date.UTC(2026, 3, 1, 1) / 1000)),
  ].map((stamp, i) =>
    A.PunchEvent.record({
      id: A.PunchEventId.of(uuid()),
      tenantId: t.id,
      employeeId: e.id,
      kind: A.PunchKind.of(i === 0 ? "clock_in" : "clock_out"),
      source: A.PunchSource.of("api"),
      occurredAt: stamp,
      recordedAt: at,
    }),
  );
  const result = calculate({
    period: { start: "2026-04-01", end: "2026-04-30" },
    rules: createJpRules({ sme: true, specialMeasureWorkplace: false }).workingTime,
    timeZoneOffset: 32400,
    weekStart: 1,
    workSystem: { kind: "fixed" },
    punches: punches.map((p) => p.toEngine()),
    dayContext: () => ({
      legalHoliday: false,
      scheduledHoliday: false,
      schedule: { start: 32400, end: 64800, breakSeconds: 3600 },
    }),
  });
  const period = A.ClosingPeriod.open({
    id: A.ClosingPeriodId.of(uuid()),
    tenantId: t.id,
    workplaceId: w.id,
    month: A.PayrollMonth.of("2026-04"),
  });
  period.close({ by: user, now: at });
  const inputData = JSON.stringify({ employeeId: e.id.value, punches: punches.map((p) => p.toEngine()) }),
    manifest = A.CalculationManifest.of({
      ruleVersion: "jp-portable-test",
      inputHash: P.Sha256Hex.of(createHash("sha256").update(inputData).digest("hex")),
      capturedAt: at,
      inputVersions: ["fixture:1"],
      inputData,
    });
  const system = A.WorkSystem.create({
    id: A.WorkSystemId.of(uuid()),
    tenantId: t.id,
    name: A.WorkSystemName.of("future-original"),
    effectiveFrom: P.CalendarDate.of("2026-04-01"),
    definition: A.WorkSystemDefinition.fixed(A.DaySchedule.of({ start: 32400, end: 64800, breakSeconds: 3600 })),
    now: at,
  });
  system.revise(P.CalendarDate.of("2026-06-01"), A.WorkSystemDefinition.monthlyVariable(), at);
  const agreement = A.OvertimeAgreement.draft({
    id: A.Agreement36Id.of(uuid()),
    tenantId: t.id,
    workplaceId: w.id,
    periodStart: P.CalendarDate.of("2026-04-01"),
    limits: A.OvertimeLimits.of({
      generalMonthly: A.WorkDuration.ofHours(45),
      generalAnnual: A.WorkDuration.ofHours(360),
      special: null,
      yearlyVariable: false,
    }),
    now: at,
  });
  const agreementConditions = [1, 2].map((version) =>
    A.AgreementConditionsRecord.create({
      tenantId: t.id,
      agreementId: agreement.id,
      version: P.Version.of(version),
      conditions: {
        generalDailyOvertimeSeconds: version === 1 ? 7200 : 3600,
        specialDailyOvertimeSeconds: null,
        employeeIds: version === 1 ? [e.id.value] : null,
        holidayWork: {
          maxDaysPerMonth: 2,
          maxSecondsPerDay: 14400,
          windows: [
            { start: 32400, end: 43200 },
            { start: 46800, end: 50400 },
          ],
        },
      },
      reference: `協定原本${version}`,
      reason: `照合版${version}`,
      recordedAt: at,
      recordedBy: user,
    }),
  );
  tx.tenants.addFirst(t);
  tx.audit.startChain(t.id);
  tx.employees.add(e);
  tx.workplaces.add(w);
  tx.overtimeAgreements.add(agreement);
  for (const record of agreementConditions) tx.agreementConditions.add(record);
  tx.workSystems.add(system);
  tx.personnelRecords.add(person);
  for (const p of punches) tx.punches.add(p);
  tx.memberships.add(
    P.Membership.create({
      id: P.MembershipId.of(uuid()),
      tenantId: t.id,
      userId: user,
      employeeId: null,
      kind: P.MembershipKind.of("employee"),
      roles: P.RoleSet.of(["admin"]),
      createdAt: at,
    }),
  );
  tx.closingPeriods.add(period);
  tx.closingPeriods.addSnapshots(t.id, [
    A.ClosingSnapshot.take({
      period,
      employeeId: e.id,
      totals: A.AttendanceTotals.of(result.totals),
      engineVersion: A.EngineVersion.of("portable-test"),
      manifest,
      report: result,
    }),
  ]);
  for (const aggregate of [t, e, w, person, ...punches, period])
    for (const event of aggregate.pullEvents()) tx.audit.append(P.auditRecordFromEvent(t.id, user, event));
  await tx.commit();
  const correction = uow.begin();
  const loadedSystem = (await correction.workSystems.findById(t.id, system.id))!;
  loadedSystem.replaceFuture(
    P.CalendarDate.of("2026-06-01"),
    A.WorkSystemDefinition.fixed(A.DaySchedule.of({ start: 36000, end: 64800, breakSeconds: 3600 })),
    P.CalendarDate.of("2026-05-01"),
    at,
  );
  correction.workSystems.correctFuture(loadedSystem, P.CalendarDate.of("2026-06-01"), {
    by: user,
    reason: "future typo",
    at,
  });
  await correction.commit();
  db.client
    .prepare(
      'INSERT INTO "user" (id,name,email,email_verified,created_at,updated_at,two_factor_enabled) VALUES (?,?,?,1,?,?,1)',
    )
    .run(user.value, "Archive Admin", "admin@example.test", at.value * 1000, at.value * 1000);
  db.client
    .prepare(
      "INSERT INTO account (id,account_id,provider_id,user_id,password,created_at,updated_at) VALUES (?,?,'credential',?,'DO-NOT-EXPORT-SECRET',?,?)",
    )
    .run(uuid(), user.value, user.value, at.value * 1000, at.value * 1000);
  // 未封印も原本を失わず保持することを検証する。
  return { db, cipher, t, e, w, period, result, user, system, agreement, agreementConditions };
}

it("portable archiveは秘密を除き、改変を宛先作成前に拒否する", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kumibase-archive-")),
    source = join(dir, "source.db"),
    file = join(dir, "export.tar"),
    bad = join(dir, "bad.tar"),
    target = join(dir, "target.db"),
    f = await sourceFixture(source);
  try {
    await exportPortable(`file:${source}`, file);
    const bytes = readFileSync(file);
    expect(execFileSync("tar", ["-tf", file], { encoding: "utf8" })).toContain("manifest.json");
    await expect(importPortable(`file:${target}`, file)).rejects.toThrow("archive_personnel_key_required");
    await expect(
      importPortable(`file:${target}`, file, {
        personnelKey: Buffer.from(new Uint8Array(32).fill(8)).toString("base64url"),
      }),
    ).rejects.toMatchObject({ name: "OperationError" });
    expect(existsSync(target)).toBe(false);
    expect(bytes.includes(Buffer.from("DO-NOT-EXPORT-SECRET"))).toBe(false);
    expect(bytes.includes(Buffer.from("1990-01-01"))).toBe(false);
    expect(bytes.includes(Buffer.from("暗号化した住所"))).toBe(false);
    const changed = Buffer.from(bytes),
      index = changed.indexOf(Buffer.from("portable-worker"));
    expect(index).toBeGreaterThan(0);
    changed[index] = 80;
    writeFileSync(bad, changed);
    await expect(importPortable(`file:${target}`, bad, importOptions)).rejects.toThrow("archive_table_hash_mismatch");
    expect(existsSync(target)).toBe(false);
    await importPortable(`file:${target}`, file, importOptions);
    const restored = openSqlite(target);
    try {
      expect(restored.client.prepare("SELECT birth_date,address FROM employee_personnel").all()).toEqual(
        f.db.client.prepare("SELECT birth_date,address FROM employee_personnel").all(),
      );
      expect(restored.client.prepare("SELECT count(*) AS n FROM account").get()).toEqual({ n: 0 });
      expect(restored.client.prepare('SELECT two_factor_enabled FROM "user"').get()).toEqual({ two_factor_enabled: 0 });
      expect(
        (
          await createSqlUnitOfWorkFactory(restored.executor, { personnelCipher: f.cipher })
            .begin()
            .personnelRecords.findByEmployee(f.t.id, f.e.id)
        )?.birthDate?.value,
      ).toBe("1990-01-01");
    } finally {
      restored.close();
    }
    await expect(importPortable(`file:${target}`, file, importOptions)).rejects.toThrow("archive_target_must_be_empty");
    const invalid = join(dir, "invalid.tar"),
      empty = join(dir, "rollback.db");
    f.db.client.pragma("ignore_check_constraints=ON");
    f.db.client.exec("UPDATE employees SET version=-1");
    f.db.client.pragma("ignore_check_constraints=OFF");
    await exportPortable(`file:${source}`, invalid);
    await expect(importPortable(`file:${empty}`, invalid, importOptions)).rejects.toThrow(/CHECK constraint/);
    const rolledBack = openSqlite(empty);
    try {
      expect(rolledBack.client.prepare("SELECT count(*) AS n FROM tenants").get()).toEqual({ n: 0 });
    } finally {
      rolledBack.close();
    }
  } finally {
    f.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it.skipIf(!bin)(
  "SQLite→PostgreSQL→SQLiteで暗号文、打刻、締め原本、日時と監査を保持する",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "kumibase-archive-cross-")),
      source = join(dir, "source.db"),
      one = join(dir, "one.tar"),
      two = join(dir, "two.tar"),
      target = join(dir, "target.db"),
      f = await sourceFixture(source),
      cluster = await startPgTestCluster(bin!);
    const pgUrl = new URL(`postgres://postgres@localhost:${cluster.superPool.options.port}/portable_target`);
    pgUrl.searchParams.set("host", String(cluster.superPool.options.host));
    let imported: pg.Pool | undefined;
    try {
      await cluster.superPool.query("CREATE DATABASE portable_target");
      await exportPortable(`file:${source}`, one);
      await importPortable(pgUrl.href, one, importOptions);
      imported = new pg.Pool({ connectionString: pgUrl.href, max: 1 });
      const sql = createSqlUnitOfWorkFactory(pgExecutor(imported), { personnelCipher: f.cipher });
      const snap = (await sql.begin().closingPeriods.listSnapshots(f.t.id, f.period.id, 1))[0]!;
      expect(snap.report).toEqual(f.result);
      expect(
        (await sql.begin().agreementConditions.history(f.t.id, f.agreement.id)).map((record) => record.toJSON()),
      ).toEqual(f.agreementConditions.map((record) => record.toJSON()));
      expect(
        (await sql.begin().workSystems.findById(f.t.id, f.system.id))?.definitionOn(P.CalendarDate.of("2026-06-01"))
          ?.schedule?.start,
      ).toBe(36000);
      expect(
        (await imported.query("SELECT kind FROM work_system_versions WHERE effective_from='2026-06-01'")).rows,
      ).toEqual([{ kind: "monthly_variable" }]);
      expect(snap.manifest?.data.ruleVersion).toBe("jp-portable-test");
      expect((await sql.begin().personnelRecords.findByEmployee(f.t.id, f.e.id))?.address?.value).toBe(
        "暗号化した住所",
      );
      expect((await imported.query('SELECT count(*)::int AS n FROM "account"')).rows).toEqual([{ n: 0 }]);
      await exportPortable(pgUrl.href, two);
      await importPortable(`file:${target}`, two, importOptions);
      const restored = openSqlite(target);
      try {
        const uow = createSqlUnitOfWorkFactory(restored.executor, { personnelCipher: f.cipher });
        expect((await uow.begin().closingPeriods.listSnapshots(f.t.id, f.period.id, 1))[0]?.report).toEqual(f.result);
        expect(restored.client.prepare('SELECT created_at FROM "user"').get()).toEqual({ created_at: at.value * 1000 });
        expect(restored.client.pragma("foreign_key_check")).toEqual([]);
        expect(
          (await uow.begin().agreementConditions.history(f.t.id, f.agreement.id)).map((record) => record.toJSON()),
        ).toEqual(f.agreementConditions.map((record) => record.toJSON()));
        expect(
          (await uow.begin().workSystems.findById(f.t.id, f.system.id))?.definitionOn(P.CalendarDate.of("2026-06-01"))
            ?.schedule?.start,
        ).toBe(36000);
        expect(restored.client.prepare("SELECT operation,reason FROM future_setting_revisions").all()).toEqual([
          { operation: "replace", reason: "future typo" },
        ]);
      } finally {
        restored.close();
      }
    } finally {
      await imported?.end();
      await cluster.stop();
      f.db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
  60_000,
);
