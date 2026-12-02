import type { AttendanceUnitOfWork, AttendanceUnitOfWorkFactory } from "@kumibase/attendance-application";
import * as A from "@kumibase/attendance-domain";
import * as P from "@kumibase/platform-domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { SqlExecutor, SqlValue } from "./executor.ts";
import { createPersonnelCipher } from "./personnel-cipher.ts";
import { createSqlUnitOfWorkFactory } from "./unit-of-work.ts";

export type BusinessHarness = {
  executor: SqlExecutor;
  run(sql: string, params: readonly SqlValue[]): Promise<void>;
  close(): Promise<void>;
};
const uuid = () => crypto.randomUUID();
const day = (value: string) => P.CalendarDate.of(value);
const now = P.Timestamp.of(100);
const later = P.Timestamp.of(200);
const user = () => P.UserId.of(uuid());
const work = A.DaySchedule.of({ start: 9 * 3600, end: 18 * 3600, breakSeconds: 3600 });
const month = A.PayrollMonth.of("2026-04");
const zeroTotals = () =>
  A.AttendanceTotals.of({
    workedSeconds: 0,
    statutorySeconds: 0,
    withinScheduledSeconds: 0,
    extraWithinStatutorySeconds: 0,
    overtimeSeconds: 0,
    overtimeOver60hSeconds: 0,
    lateNightSeconds: 0,
    legalHolidaySeconds: 0,
    paidLeaveSeconds: 0,
  });

/** 同じ契約を、SQLite・実際の workerd(D1)・権限を制限した PostgreSQL で走らせる。 */
export function defineBusinessRepositoryContract(
  name: string,
  makeHarness: () => Promise<BusinessHarness>,
  options: { rls?: boolean } = {},
): void {
  describe(`業務の永続化(${name})`, () => {
    let h: BusinessHarness;
    let uow: AttendanceUnitOfWorkFactory;
    const tenant = P.TenantId.of(uuid()),
      other = P.TenantId.of(uuid());
    beforeAll(async () => {
      h = await makeHarness();
      uow = createSqlUnitOfWorkFactory(h.executor, {
        personnelCipher: await createPersonnelCipher(new Uint8Array(32).fill(7)),
      });
      for (const t of [tenant, other])
        await h.run("INSERT INTO tenants (id,name,enterprise_size,created_at) VALUES (?,?,'sme',100)", [
          t.value,
          "会社",
        ]);
    }, 60_000);
    afterAll(async () => h?.close());
    const fixture = async (t = tenant) => {
      const e = P.Employee.register({
        id: P.EmployeeId.of(uuid()),
        tenantId: t,
        code: P.EmployeeCode.of(uuid().slice(0, 8)),
        name: P.PersonName.of("従業員"),
        nameKana: null,
        hireDate: day("2026-04-01"),
        now,
      });
      const w = P.Workplace.create({
        id: P.WorkplaceId.of(uuid()),
        tenantId: t,
        name: P.WorkplaceName.of("本社"),
        specialMeasure: true,
        timeZone: P.TimeZone.tokyo(),
        now,
      });
      const d = P.Department.create({
        id: P.DepartmentId.of(uuid()),
        tenantId: t,
        name: P.DepartmentName.of("開発"),
        parent: null,
        tree: P.DepartmentTree.of([]),
        now,
      });
      const s = A.WorkSystem.create({
        id: A.WorkSystemId.of(uuid()),
        tenantId: t,
        name: A.WorkSystemName.of("固定"),
        effectiveFrom: e.hireDate,
        definition: A.WorkSystemDefinition.fixed(work),
        now,
      });
      const tx = uow.begin();
      tx.employees.add(e);
      tx.workplaces.add(w);
      tx.departments.add(d);
      tx.workSystems.add(s);
      await tx.commit();
      return { e, w, d, s, t };
    };
    const terms = (f: Awaited<ReturnType<typeof fixture>>) => ({
      workplaceId: f.w.id,
      departmentId: f.d.id,
      jobTitle: P.JobTitle.of("開発職"),
      employmentType: P.EmploymentType.of("regular"),
    });
    const assignmentTerms = (s: A.WorkSystem) =>
      A.AttendanceTerms.of({
        workSystemId: s.id,
        leaveGrantClass: A.LeaveGrantClass.of("days3"),
        leaveGrantMethod: A.LeaveGrantMethod.fixedDate("04-01"),
        weeklyWorkdays: A.WeeklyWorkdays.of(3),
      });
    const ruleTerms = () => ({
      weekStart: A.DayOfWeek.of(1),
      closingDay: A.ClosingDay.endOfMonth(),
      autoDeductBreak: true,
      legalHoliday: A.LegalHolidayRule.weekday(A.DayOfWeek.of(0)),
    });
    const request = (e: P.Employee, payload = A.RequestPayload.breakWaiver(day("2026-04-01")), steps = 2) =>
      A.AttendanceRequest.submit({
        id: A.AttendanceRequestId.of(uuid()),
        tenantId: e.tenantId,
        employeeId: e.id,
        requestedBy: user(),
        payload,
        reason: A.Reason.of("申請\n理由"),
        requiredSteps: A.ApprovalSteps.of(steps),
        now,
      });
    const audit = (tx: ReturnType<AttendanceUnitOfWorkFactory["begin"]>, t: P.TenantId, a: P.AggregateRoot) => {
      for (const ev of a.pullEvents()) tx.audit.append(P.auditRecordFromEvent(t, null, ev));
    };

    it("36条件: 旧協定は未設定のまま、版ごとの原本と資料・理由を追記してtenant分離する", async () => {
      const f = await fixture(),
        add = uow.begin();
      const agreement = A.OvertimeAgreement.draft({
        id: A.Agreement36Id.of(uuid()),
        tenantId: tenant,
        workplaceId: f.w.id,
        periodStart: day("2026-04-01"),
        limits: A.OvertimeLimits.of({
          generalMonthly: A.WorkDuration.ofHours(45),
          generalAnnual: A.WorkDuration.ofHours(360),
          special: null,
          yearlyVariable: false,
        }),
        now,
      });
      add.overtimeAgreements.add(agreement);
      await add.commit();
      expect(await uow.begin().agreementConditions.latest(tenant, agreement.id)).toBeNull();
      const record = (version: number, employeeIds: readonly string[] | null = [f.e.id.value], at = later) =>
        A.AgreementConditionsRecord.create({
          tenantId: tenant,
          agreementId: agreement.id,
          version: P.Version.of(version),
          conditions: {
            generalDailyOvertimeSeconds: 7200,
            specialDailyOvertimeSeconds: null,
            employeeIds,
            holidayWork: {
              maxDaysPerMonth: 2,
              maxSecondsPerDay: 14400,
              windows: [
                { start: 32400, end: 43200 },
                { start: 46800, end: 50400 },
              ],
            },
          },
          reference: `原本資料${version}`,
          reason: `条件照合${version}`,
          recordedAt: at,
          recordedBy: user(),
        });
      const first = record(1),
        one = uow.begin();
      one.agreementConditions.add(first);
      await one.commit();
      const second = record(2, null),
        two = uow.begin();
      two.agreementConditions.add(second);
      await two.commit();
      expect((await uow.begin().agreementConditions.history(tenant, agreement.id)).map((r) => r.toJSON())).toEqual([
        first.toJSON(),
        second.toJSON(),
      ]);
      expect((await uow.begin().agreementConditions.latest(tenant, agreement.id))?.toJSON()).toEqual(second.toJSON());
      expect(await uow.begin().agreementConditions.latest(other, agreement.id)).toBeNull();
      expect(await uow.begin().agreementConditions.history(other, agreement.id)).toEqual([]);
      for (const sql of [
        "UPDATE agreement_conditions SET reference='changed' WHERE tenant_id=? AND agreement_id=?",
        "DELETE FROM agreement_conditions WHERE tenant_id=? AND agreement_id=?",
      ])
        await expect(h.run(sql, [tenant.value, agreement.id.value])).rejects.toThrow(
          /agreement_conditions_append_only/,
        );
      await expect(
        h.run(
          "INSERT INTO agreement_conditions(tenant_id,agreement_id,version,conditions,reference,reason,recorded_at,recorded_by) VALUES (?,?,4,?,'raw','raw',200,?)",
          [tenant.value, agreement.id.value, JSON.stringify(second.conditions), user().value],
        ),
      ).rejects.toThrow(/agreement_conditions_stale_version/);
      const hole = uow.begin();
      hole.agreementConditions.add(record(4));
      await expect(hole.commit()).rejects.toThrow(P.ConflictError);
      const backdated = uow.begin();
      backdated.agreementConditions.add(record(3, null, now));
      await expect(backdated.commit()).rejects.toThrow(/agreement_conditions_time_reversed/);
      const mismatch = uow.begin();
      mismatch.agreementConditions.add(
        A.AgreementConditionsRecord.create({
          ...record(1, null).toJSON(),
          tenantId: other,
          agreementId: agreement.id,
          version: P.Version.initial(),
          recordedAt: later,
          recordedBy: user(),
        }),
      );
      await expect(mismatch.commit()).rejects.toThrow(/FOREIGN KEY|foreign key|conflict/);
      const otherEmployee = await fixture(other),
        scope = uow.begin();
      scope.agreementConditions.add(record(3, [otherEmployee.e.id.value]));
      await expect(scope.commit()).rejects.toThrow(/agreement_conditions_employee_scope/);
      expect(await uow.begin().agreementConditions.history(tenant, agreement.id)).toHaveLength(2);
    });

    it("36条件: 同じ版の同時追記とtenant世代CASは一方だけ成功し監査もrollbackする", async () => {
      const f = await fixture(),
        add = uow.begin(),
        agreement = A.OvertimeAgreement.draft({
          id: A.Agreement36Id.of(uuid()),
          tenantId: tenant,
          workplaceId: f.w.id,
          periodStart: day("2026-04-01"),
          limits: A.OvertimeLimits.of({
            generalMonthly: A.WorkDuration.ofHours(45),
            generalAnnual: A.WorkDuration.ofHours(360),
            special: null,
            yearlyVariable: false,
          }),
          now,
        });
      add.overtimeAgreements.add(agreement);
      await add.commit();
      const make = (version: number) =>
        A.AgreementConditionsRecord.create({
          tenantId: tenant,
          agreementId: agreement.id,
          version: P.Version.of(version),
          conditions: {
            generalDailyOvertimeSeconds: 7200,
            specialDailyOvertimeSeconds: null,
            employeeIds: null,
            holidayWork: null,
          },
          reference: "原本",
          reason: "照合",
          recordedAt: later,
          recordedBy: user(),
        });
      const txs = [uow.begin(), uow.begin()];
      for (const tx of txs) {
        tx.agreementConditions.add(make(1));
        tx.audit.append(
          P.auditRecordFromEvent(tenant, null, {
            type: P.AuditAction.of("agreement.conditions"),
            subject: P.AuditSubject.ref("agreement", agreement.id),
            occurredAt: later,
            data: P.AuditData.of({ version: 1 }),
          }),
        );
      }
      const outcomes = await Promise.allSettled(txs.map((tx) => tx.commit()));
      expect(outcomes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(outcomes.filter((r) => r.status === "rejected")).toHaveLength(1);
      expect(await uow.begin().agreementConditions.history(tenant, agreement.id)).toHaveLength(1);
      expect(
        (await uow.begin().audit.listUnsealed(tenant, 1000)).filter(
          (r) => r.subject.value === `agreement:${agreement.id.value}`,
        ),
      ).toHaveLength(1);
      const old = await uow.begin().revision.read(tenant),
        stale = uow.begin();
      stale.agreementConditions.add(make(2));
      stale.revision.expect(tenant, old);
      const edit = uow.begin(),
        employee = (await edit.employees.findById(tenant, f.e.id))!;
      employee.rename(P.PersonName.of("競合変更"), null, later);
      edit.employees.update(employee);
      await edit.commit();
      await expect(stale.commit()).rejects.toThrow(P.ConflictError);
      expect((await uow.begin().agreementConditions.latest(tenant, agreement.id))?.version.value).toBe(1);
    });

    it("入力世代のCASは途中の変更を検出し、業務と監査をまとめて取り消す", async () => {
      const f = await fixture(),
        old = await uow.begin().revision.read(tenant),
        edit = uow.begin();
      const e = (await edit.employees.findById(tenant, f.e.id))!;
      e.rename(P.PersonName.of("変更後"), null, later);
      edit.employees.update(e);
      await edit.commit();
      expect(await uow.begin().revision.read(tenant)).toBe(old + 1);
      const stale = uow.begin();
      stale.revision.expect(tenant, old);
      f.w.rename(P.WorkplaceName.of("上書きされない"), later);
      stale.workplaces.update(f.w);
      audit(stale, tenant, f.w);
      await expect(stale.commit()).rejects.toThrow(P.ConflictError);
      expect((await uow.begin().workplaces.findById(tenant, f.w.id))!.name.value).toBe("本社");
      expect(await uow.begin().revision.read(tenant)).toBe(old + 1);
    });
    it("所属停止とロール変更は版を検査し、次の認可から停止を適用する", async () => {
      const f = await fixture(),
        member = P.Membership.create({
          id: P.MembershipId.of(uuid()),
          tenantId: tenant,
          userId: user(),
          kind: P.MembershipKind.of("employee"),
          employeeId: f.e.id,
          roles: P.RoleSet.of(["member"]),
          createdAt: now,
        });
      const add = uow.begin();
      add.memberships.add(member);
      await add.commit();
      const x = uow.begin(),
        y = uow.begin(),
        a = (await x.memberships.listByUser(member.userId))[0]!,
        b = (await y.memberships.listByUser(member.userId))[0]!;
      a.suspend(user(), later);
      x.memberships.update(a);
      await x.commit();
      b.changeRoles(P.RoleSet.of(["hr"]), user(), later);
      y.memberships.update(b);
      await expect(y.commit()).rejects.toThrow(P.ConflictError);
      const loaded = (await uow.begin().memberships.listByUser(member.userId))[0]!;
      expect(loaded.suspendedAt?.value).toBe(later.value);
      expect(() => loaded.authorize("attendance.view", { employeeId: f.e.id })).toThrow(P.ForbiddenError);
      expect((await uow.begin().memberships.listByTenant(other)).some((v) => v.id.equals(member.id))).toBe(false);
    });
    it("締めmanifestを復元し、入力のハッシュ違いは締め全体を取り消す", async () => {
      const f = await fixture(),
        period = A.ClosingPeriod.open({
          id: A.ClosingPeriodId.of(uuid()),
          tenantId: tenant,
          workplaceId: f.w.id,
          month,
        });
      period.close({ by: user(), now });
      const inputData = JSON.stringify({ employeeId: f.e.id, rawPunches: [] });
      const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(inputData)));
      const hash = P.Sha256Hex.of([...bytes].map((v) => v.toString(16).padStart(2, "0")).join(""));
      const manifest = A.CalculationManifest.of({
        ruleVersion: "jp-test",
        inputHash: hash,
        capturedAt: now,
        inputVersions: ["fixture:1"],
        inputData,
      });
      const tx = uow.begin();
      tx.closingPeriods.add(period);
      tx.closingPeriods.addSnapshots(tenant, [
        A.ClosingSnapshot.take({
          period,
          employeeId: f.e.id,
          totals: zeroTotals(),
          engineVersion: A.EngineVersion.of("test"),
          manifest,
        }),
      ]);
      await tx.commit();
      expect((await uow.begin().closingPeriods.listSnapshots(tenant, period.id, 1))[0]!.manifest!.toJSON()).toEqual(
        manifest.toJSON(),
      );
      const another = A.ClosingPeriod.open({
        id: A.ClosingPeriodId.of(uuid()),
        tenantId: tenant,
        workplaceId: f.w.id,
        month: A.PayrollMonth.of("2026-05"),
      });
      another.close({ by: user(), now });
      const bad = uow.begin();
      bad.closingPeriods.add(another);
      bad.closingPeriods.addSnapshots(tenant, [
        A.ClosingSnapshot.take({
          period: another,
          employeeId: f.e.id,
          totals: zeroTotals(),
          engineVersion: A.EngineVersion.of("test"),
          manifest: A.CalculationManifest.of({
            ruleVersion: "jp-test",
            inputHash: P.Sha256Hex.GENESIS,
            capturedAt: now,
            inputVersions: [],
            inputData,
          }),
        }),
      ]);
      await expect(bad.commit()).rejects.toMatchObject({ code: "calculation_input_hash_mismatch" });
      expect(await uow.begin().closingPeriods.find(tenant, f.w.id, another.month)).toBeNull();
    });
    it("法定等の休業はtenant分離・取消履歴を保持し、再取消は競合する", async () => {
      const f = await fixture(),
        record = A.AbsenceRecord.record({
          id: A.AbsenceRecordId.of(uuid()),
          tenantId: tenant,
          employeeId: f.e.id,
          start: day("2026-04-01"),
          end: day("2026-04-02"),
          unit: "day",
          secondsPerDay: null,
          policy: {
            kind: "maternity",
            attendanceTreatment: "deemed",
            paid: false,
            reference: "reviewed",
            effectiveFrom: day("2026-01-01"),
            effectiveTo: null,
          },
          reviewedBy: user(),
          reviewedAt: now,
        });
      const add = uow.begin();
      add.absences.add(record);
      await add.commit();
      expect(await uow.begin().absences.listByEmployee(other, f.e.id)).toEqual([]);
      const x = uow.begin(),
        y = uow.begin(),
        a = (await x.absences.listByEmployee(tenant, f.e.id))[0]!,
        b = (await y.absences.listByEmployee(tenant, f.e.id))[0]!;
      a.cancel(later);
      b.cancel(later);
      x.absences.saveCancellation(a);
      y.absences.saveCancellation(b);
      await x.commit();
      await expect(y.commit()).rejects.toThrow(P.ConflictError);
      expect((await uow.begin().absences.listByEmployee(tenant, f.e.id))[0]!.isActive).toBe(false);
    });

    it("事業場・部署を保存して復元し、変更は commit まで見えず、他テナントからは見えない", async () => {
      const f = await fixture();
      const tx = uow.begin();
      const w = (await tx.workplaces.findById(tenant, f.w.id))!,
        d = (await tx.departments.findById(tenant, f.d.id))!;
      expect(w.timeZone.value).toBe("Asia/Tokyo");
      expect(w.specialMeasure).toBe(true);
      expect(w.pullEvents()).toEqual([]);
      expect(d.pullEvents()).toEqual([]);
      w.rename(P.WorkplaceName.of("新本社"), later);
      d.rename(P.DepartmentName.of("研究"), later);
      tx.workplaces.update(w);
      tx.departments.update(d);
      expect((await uow.begin().workplaces.findById(tenant, w.id))!.name.value).toBe("本社");
      await tx.commit();
      expect((await uow.begin().workplaces.findById(tenant, w.id))!.version.value).toBe(2);
      expect((await uow.begin().departments.findById(tenant, d.id))!.name.value).toBe("研究");
      expect(await tx.workplaces.findById(other, w.id)).toBeNull();
      expect(await tx.departments.findById(other, d.id)).toBeNull();
      expect((await tx.workplaces.listByTenant(tenant)).some((v) => v.id.equals(w.id))).toBe(true);
      expect((await tx.departments.listByTenant(tenant)).some((v) => v.id.equals(d.id))).toBe(true);
    });
    it("雇用条件は新しい版だけを追記し、過去の日の値と版を保つ", async () => {
      const f = await fixture();
      const original = P.EmploymentHistory.start({
        employeeId: f.e.id,
        tenantId: tenant,
        hireDate: f.e.hireDate,
        terms: terms(f),
        now,
      });
      const add = uow.begin();
      add.employmentHistories.add(original);
      await add.commit();
      const tx = uow.begin(),
        h1 = (await tx.employmentHistories.findByEmployee(tenant, f.e.id))!;
      h1.change(
        day("2026-05-01"),
        { ...terms(f), employmentType: P.EmploymentType.of("part_time"), departmentId: null, jobTitle: null },
        later,
      );
      h1.change(day("2026-06-01"), terms(f), later);
      tx.employmentHistories.update(h1);
      await tx.commit();
      const loaded = (await uow.begin().employmentHistories.findByEmployee(tenant, f.e.id))!;
      expect(loaded.version.value).toBe(2);
      expect(loaded.history.entries).toHaveLength(3);
      expect(loaded.termsOn(day("2026-04-30"))!.employmentType.value).toBe("regular");
      expect(loaded.termsOn(day("2026-05-01"))!.departmentId).toBeNull();
      expect(loaded.pullEvents()).toEqual([]);
      expect(await tx.employmentHistories.findByEmployee(other, f.e.id)).toBeNull();
    });
    it("未来設定訂正は原本を保持し、取消後の再追記とtenant境界を保つ", async () => {
      const f = await fixture();
      // Upgrade compatibility: future detail already existed before overlay support.
      await h.run(
        'INSERT INTO work_system_versions (tenant_id,work_system_id,effective_from,kind,start,"end",break_seconds) SELECT tenant_id,work_system_id,\'2026-06-01\',kind,start,"end",break_seconds FROM work_system_versions WHERE tenant_id=? AND work_system_id=?',
        [tenant.value, f.s.id.value],
      );
      const query = "SELECT * FROM work_system_versions WHERE tenant_id=? AND work_system_id=? ORDER BY effective_from";
      const original = await h.executor.read({ tenantId: tenant.value }, query, [tenant.value, f.s.id.value]);
      const correction = uow.begin(),
        system = (await correction.workSystems.findById(tenant, f.s.id))!;
      system.replaceFuture(day("2026-06-01"), A.WorkSystemDefinition.monthlyVariable(), day("2026-05-01"), later);
      correction.workSystems.correctFuture(system, day("2026-06-01"), { by: user(), reason: "future typo", at: later });
      await correction.commit();
      expect(await h.executor.read({ tenantId: tenant.value }, query, [tenant.value, f.s.id.value])).toEqual(original);
      expect(
        (await uow.begin().workSystems.findById(tenant, f.s.id))?.definitionOn(day("2026-06-01"))?.kind.value,
      ).toBe("monthly_variable");
      const cancel = uow.begin(),
        cancelled = (await cancel.workSystems.findById(tenant, f.s.id))!;
      cancelled.cancelFuture(day("2026-06-01"), day("2026-05-01"), later);
      cancel.workSystems.correctFuture(cancelled, day("2026-06-01"), { by: user(), reason: "cancel typo", at: later });
      await cancel.commit();
      const append = uow.begin(),
        readded = (await append.workSystems.findById(tenant, f.s.id))!;
      readded.revise(day("2026-05-01"), A.WorkSystemDefinition.monthlyVariable(), later);
      readded.revise(day("2026-06-01"), A.WorkSystemDefinition.fixed(work), later);
      append.workSystems.update(readded);
      await append.commit();
      expect(
        (await uow.begin().workSystems.findById(tenant, f.s.id))?.history.entries.map((e) => e.effectiveFrom.value),
      ).toEqual(["2026-04-01", "2026-05-01", "2026-06-01"]);
      expect(await h.executor.read({ tenantId: tenant.value }, query, [tenant.value, f.s.id.value])).toEqual(original);
      for (const sql of [
        "UPDATE future_setting_revisions SET reason='changed' WHERE tenant_id=? AND aggregate_id=?",
        "DELETE FROM future_setting_revisions WHERE tenant_id=? AND aggregate_id=?",
      ])
        await expect(h.run(sql, [tenant.value, f.s.id.value])).rejects.toThrow(/append_only/);
      for (const sql of [
        "UPDATE work_system_versions SET kind='monthly_variable' WHERE tenant_id=? AND work_system_id=?",
        "DELETE FROM work_system_versions WHERE tenant_id=? AND work_system_id=?",
      ])
        await expect(h.run(sql, [tenant.value, f.s.id.value])).rejects.toThrow(
          /immutable|append.only|history|conflict/,
        );
      const revisions = await h.executor.read(
        { tenantId: tenant.value },
        "SELECT operation,reason,actor_user_id,recorded_at FROM future_setting_revisions WHERE tenant_id=? AND aggregate_id=? ORDER BY effective_from,revision_no",
        [tenant.value, f.s.id.value],
      );
      expect(revisions).toHaveLength(4);
      expect(
        revisions.some(
          (r) =>
            r.operation === "replace" &&
            r.reason === "future typo" &&
            r.actor_user_id &&
            Number(r.recorded_at) === later.value,
        ),
      ).toBe(true);
      const payload = JSON.stringify({ ...original[0], effective_from: "2026-06-01" });
      for (const [reason, by, atValue] of [
        ["", user().value, 200],
        ["valid", "invalid-user", 200],
        ["valid", user().value, 200.5],
      ] as const)
        await expect(
          h.run(
            "INSERT INTO future_setting_revisions(tenant_id,kind,aggregate_id,effective_from,revision_no,operation,payload,reason,actor_user_id,recorded_at) VALUES (?,'system',?,'2026-06-01',4,'replace',?,?,?,?)",
            [tenant.value, f.s.id.value, payload, reason, by, atValue],
          ),
        ).rejects.toThrow(/future_setting|invalid input syntax/);
      expect(await uow.begin().workSystems.findById(other, f.s.id)).toBeNull();
      await expect(
        h.executor.commit({ tenantId: other.value }, [
          {
            sql: "INSERT INTO future_setting_revisions(tenant_id,kind,aggregate_id,effective_from,revision_no,operation,payload,reason,actor_user_id,recorded_at) VALUES (?,'system',?,'2026-06-01',1,'cancel',NULL,'x',?,200)",
            params: [other.value, f.s.id.value, user().value],
          },
        ]),
      ).rejects.toThrow(/future_setting_header_missing|conflict/);
    });
    it("勤務制度は固定・フレックス・変形の履歴を復元し、改名だけの更新でも版を進める", async () => {
      const f = await fixture(),
        tx = uow.begin();
      const s = (await tx.workSystems.findById(tenant, f.s.id))!;
      s.revise(
        day("2026-05-01"),
        A.WorkSystemDefinition.flexTime({
          settlementMonths: A.SettlementMonths.of(3),
          frameBasis: A.FlexFrameBasis.of("scheduled_days"),
          contractSeconds: A.WorkDuration.ofHours(480),
          standardDaySeconds: A.WorkDuration.ofHours(8),
        }),
        later,
      );
      s.revise(day("2026-08-01"), A.WorkSystemDefinition.monthlyVariable(), later);
      s.revise(
        day("2026-11-01"),
        A.WorkSystemDefinition.fixed(
          work,
          Array.from({ length: 7 }, (_, weekday) => ({
            day: weekday,
            schedule: weekday === 0 || weekday === 6 ? null : work,
          })),
        ),
        later,
      );
      tx.workSystems.update(s);
      await tx.commit();
      const next = uow.begin(),
        saved = (await next.workSystems.findById(tenant, s.id))!;
      expect(saved.definitionOn(day("2026-04-01"))!.schedule!.engine).toEqual(work.engine);
      expect(saved.definitionOn(day("2026-05-01"))!.flex!.contractSeconds!.seconds).toBe(480 * 3600);
      expect(saved.definitionOn(day("2026-05-01"))!.flex!.standardDaySeconds!.seconds).toBe(8 * 3600);
      expect(saved.definitionOn(day("2026-11-01"))!.scheduleOn(0)).toBeNull();
      expect(saved.definitionOn(day("2026-11-01"))!.scheduleOn(1)!.engine).toEqual(work.engine);
      expect(saved.definitionOn(day("2026-08-01"))!.kind.value).toBe("monthly_variable");
      saved.rename(A.WorkSystemName.of("新制度"), later);
      next.workSystems.update(saved);
      await next.commit();
      expect((await next.workSystems.listByTenant(tenant)).find((v) => v.id.equals(s.id))!.version.value).toBe(3);
      expect(await next.workSystems.findById(other, s.id)).toBeNull();
    });
    it("勤怠の割り当て・就業規則・休日カレンダーは履歴を追記し、個別指定は追加・削除する", async () => {
      const f = await fixture();
      const a = A.AttendanceAssignment.start({
        employeeId: f.e.id,
        tenantId: tenant,
        effectiveFrom: f.e.hireDate,
        terms: assignmentTerms(f.s),
        now,
      });
      const r = A.WorkRule.start({
        workplaceId: f.w.id,
        tenantId: tenant,
        effectiveFrom: f.e.hireDate,
        terms: ruleTerms(),
        now,
      });
      const c = A.HolidayCalendar.start({
        workplaceId: f.w.id,
        tenantId: tenant,
        effectiveFrom: f.e.hireDate,
        pattern: A.HolidayPattern.of(A.DaysOfWeek.of([0, 6]), true),
        now,
      });
      const tx = uow.begin();
      tx.attendanceAssignments.add(a);
      tx.workRules.add(r);
      tx.holidayCalendars.add(c);
      await tx.commit();
      const next = uow.begin(),
        a1 = (await next.attendanceAssignments.findByEmployee(tenant, f.e.id))!,
        r1 = (await next.workRules.findByWorkplace(tenant, f.w.id))!,
        c1 = (await next.holidayCalendars.findByWorkplace(tenant, f.w.id))!;
      a1.change(
        day("2026-05-01"),
        A.AttendanceTerms.of({
          workSystemId: f.s.id,
          leaveGrantClass: A.LeaveGrantClass.of("full"),
          leaveGrantMethod: A.LeaveGrantMethod.hireDate(),
          weeklyWorkdays: null,
          annualWorkdays: 200,
          weeklyContractSeconds: 86400,
          hourlyLeaveAgreement: A.HourlyLeaveAgreement.of({
            reference: "2026年度の労使協定",
            yearStartMonthDay: "04-01",
            unitHours: 1,
            hoursPerDay: 8,
          }),
        }),
        later,
      );
      r1.revise(
        day("2026-05-01"),
        { ...ruleTerms(), legalHoliday: A.LegalHolidayRule.calendar(), closingDay: A.ClosingDay.of(20) },
        later,
      );
      c1.revise(day("2026-05-01"), A.HolidayPattern.of(A.DaysOfWeek.of([0]), false), later);
      next.attendanceAssignments.update(a1);
      next.workRules.update(r1);
      next.holidayCalendars.update(c1);
      const o = A.CalendarOverride.set({
        id: A.CalendarOverrideId.of(uuid()),
        tenantId: tenant,
        workplaceId: f.w.id,
        date: day("2026-05-03"),
        kind: A.CalendarDayKind.of("workday"),
        createdAt: later,
      });
      next.calendarOverrides.add(o);
      await next.commit();
      const check = uow.begin();
      expect(
        (await check.attendanceAssignments.findByEmployee(tenant, f.e.id))!.termsOn(day("2026-04-01"))!.leaveGrantMethod
          .monthDay,
      ).toBe("04-01");
      expect(
        (await check.attendanceAssignments.findByEmployee(tenant, f.e.id))!.termsOn(day("2026-05-01"))!.weeklyWorkdays,
      ).toBeNull();
      const assigned = (await check.attendanceAssignments.findByEmployee(tenant, f.e.id))!.termsOn(day("2026-05-01"))!;
      expect(assigned.annualWorkdays).toBe(200);
      expect(assigned.weeklyContractSeconds).toBe(86400);
      expect(assigned.hourlyLeaveAgreement?.value).toEqual({
        reference: "2026年度の労使協定",
        yearStartMonthDay: "04-01",
        unitHours: 1,
        hoursPerDay: 8,
      });
      expect(
        (await check.workRules.findByWorkplace(tenant, f.w.id))!.termsOn(day("2026-05-01"))!.closingDay.value,
      ).toBe(20);
      expect(
        (await check.holidayCalendars.findByWorkplace(tenant, f.w.id))!.patternOn(day("2026-05-01"))!.holidayWeekdays
          .values,
      ).toEqual([0]);
      expect(
        await check.calendarOverrides.listByWorkplace(other, f.w.id, day("2026-05-01"), day("2026-05-31")),
      ).toEqual([]);
      expect((await check.calendarOverrides.listByWorkplace(tenant, f.w.id, o.date, o.date))[0]!.kind.value).toBe(
        "workday",
      );
      check.calendarOverrides.remove(o);
      await check.commit();
      expect(await check.calendarOverrides.listByWorkplace(tenant, f.w.id, o.date, o.date)).toEqual([]);
    });
    it("個人情報は暗号文で保存し、鍵・従業員・列が違えば復号できず、匿名化は元に戻せない", async () => {
      const f = await fixture();
      const p = P.PersonnelRecord.create({ employeeId: f.e.id, tenantId: tenant, now });
      p.update(
        {
          birthDate: day("1990-01-02"),
          gender: P.Gender.of("female"),
          address: P.PostalAddress.of("東京都港区"),
          retireReason: P.RetireReason.of("自己都合"),
          statutoryDetails: P.StatutoryPersonnelDetails.of({
            careerHistory: "2026年入社",
            workDescription: "開発業務",
            deathDate: null,
            deathCause: null,
          }),
        },
        now,
      );
      const tx = uow.begin();
      tx.personnelRecords.add(p);
      audit(tx, tenant, p);
      await tx.commit();
      const [raw] = await h.executor.read(
        { tenantId: tenant.value },
        "SELECT * FROM employee_personnel WHERE tenant_id = ? AND employee_id = ?",
        [tenant.value, f.e.id.value],
      );
      expect(raw!.birth_date).toMatch(/^v1\./);
      expect(raw!.address).toMatch(/^v1\./);
      expect(raw!.statutory_details).toMatch(/^v1\./);
      expect(JSON.stringify(raw)).not.toContain("開発業務");
      expect(JSON.stringify(raw)).not.toContain("東京都港区");
      const check = uow.begin(),
        loaded = (await check.personnelRecords.findByEmployee(tenant, f.e.id))!;
      expect(loaded.birthDate!.value).toBe("1990-01-02");
      expect(loaded.address!.value).toBe("東京都港区");
      expect(loaded.statutoryDetails?.value.workDescription).toBe("開発業務");
      expect(await check.personnelRecords.findByEmployee(other, f.e.id)).toBeNull();
      const wrong = createSqlUnitOfWorkFactory(h.executor, {
        personnelCipher: await createPersonnelCipher(new Uint8Array(32).fill(8)),
      });
      await expect(wrong.begin().personnelRecords.findByEmployee(tenant, f.e.id)).rejects.toThrow(
        /operation|decrypt|cipher|authenticate/i,
      );
      const cipher = await createPersonnelCipher(new Uint8Array(32).fill(7));
      await expect(cipher.decrypt(String(raw!.address), `${tenant.value}:${f.e.id.value}:birth_date`)).rejects.toThrow(
        /operation|decrypt|cipher|authenticate/i,
      );
      await expect(cipher.decrypt(String(raw!.address), `${tenant.value}:${uuid()}:address`)).rejects.toThrow(
        /operation|decrypt|cipher|authenticate/i,
      );
      loaded.anonymize(later);
      check.personnelRecords.update(loaded);
      await check.commit();
      const saved = (await check.personnelRecords.findByEmployee(tenant, f.e.id))!;
      expect(saved.address).toBeNull();
      expect(saved.statutoryDetails).toBeNull();
      expect(saved.birthDate).toBeNull();
      expect(saved.anonymizedAt!.value).toBe(200);
      expect(() => saved.update({ address: P.PostalAddress.of("復元") }, later)).toThrow(/personnel_record_anonymized/);
      const records = await tx.audit.listUnsealed(tenant, 1000);
      expect(JSON.stringify(records)).not.toContain("東京都港区");
    });
    it("暗号鍵なし・暗号化に失敗した保存は、先に積んだ業務データも確定しない", async () => {
      const f = await fixture(),
        p = P.PersonnelRecord.create({ employeeId: f.e.id, tenantId: tenant, now });
      p.update({ address: P.PostalAddress.of("住所") }, now);
      const noKey = createSqlUnitOfWorkFactory(h.executor).begin();
      expect(() => noKey.personnelRecords.add(p)).toThrow(/encryption key/);
      const bad = createSqlUnitOfWorkFactory(h.executor, {
        personnelCipher: {
          encrypt: async () => {
            throw new Error("encryption failed");
          },
          decrypt: async () => {
            throw new Error("decryption failed");
          },
        },
      }).begin();
      const w = (await bad.workplaces.findById(tenant, f.w.id))!;
      w.rename(P.WorkplaceName.of("失敗"), later);
      bad.workplaces.update(w);
      bad.personnelRecords.add(p);
      await expect(bad.commit()).rejects.toThrow(/encryption failed/);
      expect((await uow.begin().workplaces.findById(tenant, w.id))!.name.value).toBe("本社");
      expect(await uow.begin().personnelRecords.findByEmployee(tenant, f.e.id)).toBeNull();
    });
    it("シフトの置換は履歴を残し、同じ旧シフトの同時置換は1件だけ確定する", async () => {
      const f = await fixture(),
        s = A.ShiftAssignment.assign({
          id: A.ShiftAssignmentId.of(uuid()),
          tenantId: tenant,
          employeeId: f.e.id,
          date: f.e.hireDate,
          schedule: work,
          createdAt: now,
        }),
        add = uow.begin();
      add.shifts.add(s);
      await add.commit();
      const x = uow.begin(),
        y = uow.begin(),
        a = (await x.shifts.findById(tenant, s.id))!,
        b = (await y.shifts.findById(tenant, s.id))!;
      const n = a.supersede({ id: A.ShiftAssignmentId.of(uuid()), schedule: null, now: later }),
        m = b.supersede({ id: A.ShiftAssignmentId.of(uuid()), schedule: work, now: later });
      x.shifts.markSuperseded(a);
      x.shifts.add(n);
      y.shifts.markSuperseded(b);
      y.shifts.add(m);
      const results = await Promise.allSettled([x.commit(), y.commit()]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      for (const rejected of results.filter((result) => result.status === "rejected"))
        expect(rejected.reason).toBeInstanceOf(P.ConflictError);
      const current = await x.shifts.listCurrent(tenant, f.e.id, f.e.hireDate, f.e.hireDate);
      expect(current).toHaveLength(1);
      expect((await x.shifts.findById(tenant, s.id))!.supersededBy!.value).toBe(current[0]!.id.value);
      expect(await x.shifts.findById(other, s.id)).toBeNull();
    });
    it("多段承認は判断を追記して復元し、同時承認は1件だけ、監査記録も一緒に取り消す", async () => {
      const f = await fixture(),
        r = request(f.e),
        add = uow.begin();
      add.requests.add(r);
      await add.commit();
      const x = uow.begin(),
        y = uow.begin(),
        a = (await x.requests.findById(tenant, r.id))!,
        b = (await y.requests.findById(tenant, r.id))!;
      a.approve({ by: user(), comment: A.Comment.of("確認\n済"), now: later });
      b.approve({ by: user(), comment: null, now: later });
      x.requests.update(a);
      y.requests.update(b);
      const before = await x.audit.countUnsealed(tenant);
      audit(x, tenant, a);
      audit(y, tenant, b);
      const results = await Promise.allSettled([x.commit(), y.commit()]);
      expect(results.filter((v) => v.status === "fulfilled")).toHaveLength(1);
      for (const rejected of results.filter((result) => result.status === "rejected"))
        expect(rejected.reason).toBeInstanceOf(P.ConflictError);
      expect(await x.audit.countUnsealed(tenant)).toBe(before + 1);
      const last = uow.begin(),
        v = (await last.requests.findById(tenant, r.id))!;
      expect(v.currentStep).toBe(2);
      expect(v.decisions).toHaveLength(1);
      expect(v.pullEvents()).toEqual([]);
      v.approve({ by: user(), comment: null, now: later });
      last.requests.update(v);
      await last.commit();
      expect((await last.requests.findById(tenant, r.id))!.isApproved).toBe(true);
      expect((await last.requests.listPending(tenant)).some((item) => item.id.equals(r.id))).toBe(false);
      expect(await last.requests.listByEmployee(tenant, f.e.id)).toHaveLength(1);
      expect(await last.requests.findById(other, r.id)).toBeNull();
    });
    it("修正申請の複数項目と打刻の置換・取消しを保存し、期間外へ動いた修正も解決する", async () => {
      const f = await fixture(),
        p = A.PunchEvent.record({
          id: A.PunchEventId.of(uuid()),
          tenantId: tenant,
          employeeId: f.e.id,
          kind: A.PunchKind.of("clock_in"),
          occurredAt: P.Timestamp.of(10),
          recordedAt: now,
          source: A.PunchSource.of("web"),
          evidence: {
            ip: A.IpAddress.of("127.0.0.1"),
            userAgent: A.UserAgent.of("Browser"),
            location: A.GeoPoint.of(35.1, 139.1),
          },
        });
      const r = request(
        f.e,
        A.RequestPayload.punchCorrection(f.e.hireDate, [
          { target: p.id, kind: p.kind, at: P.Timestamp.of(500) },
          { target: null, kind: A.PunchKind.of("clock_out"), at: P.Timestamp.of(600) },
        ]),
        1,
      );
      r.approve({ by: user(), comment: null, now: later });
      const add = uow.begin();
      add.punches.add(p);
      add.requests.add(r);
      await add.commit();
      const correction = A.PunchEvent.correct({
          id: A.PunchEventId.of(uuid()),
          target: p,
          tenantId: tenant,
          employeeId: f.e.id,
          kind: p.kind,
          occurredAt: P.Timestamp.of(500),
          recordedAt: P.Timestamp.of(1000),
          requestId: r.id,
        }),
        save = uow.begin();
      save.punches.add(correction);
      await save.commit();
      const rows = await save.punches.listByEmployee(tenant, f.e.id, P.Timestamp.of(0), P.Timestamp.of(20));
      expect(rows).toHaveLength(2);
      expect(rows.find((v) => v.id.equals(p.id))!.evidence.location!.lat).toBe(35.1);
      expect(A.PunchLog.of(f.e.id, rows).current()[0]!.occurredAt.value).toBe(500);
      expect((await save.requests.findById(tenant, r.id))!.payload.corrections).toHaveLength(2);
      const duplicate = uow.begin();
      duplicate.punches.add(
        A.PunchEvent.correct({
          id: A.PunchEventId.of(uuid()),
          target: p,
          tenantId: tenant,
          employeeId: f.e.id,
          kind: p.kind,
          occurredAt: P.Timestamp.of(500),
          recordedAt: P.Timestamp.of(1000),
          requestId: r.id,
        }),
      );
      await expect(duplicate.commit()).rejects.toThrow(P.ConflictError);
      const cancel = request(
        f.e,
        A.RequestPayload.punchCorrection(f.e.hireDate, [{ target: correction.id, kind: p.kind, at: null }]),
        1,
      );
      cancel.approve({ by: user(), comment: null, now: later });
      const voided = A.PunchEvent.void({
        id: A.PunchEventId.of(uuid()),
        target: correction,
        recordedAt: P.Timestamp.of(1001),
        requestId: cancel.id,
      });
      const tx = uow.begin();
      tx.requests.add(cancel);
      tx.punches.add(voided);
      await tx.commit();
      expect(
        A.PunchLog.of(
          f.e.id,
          await tx.punches.listByEmployee(tenant, f.e.id, P.Timestamp.of(0), P.Timestamp.of(20)),
        ).current(),
      ).toEqual([]);
      expect(await tx.punches.listByEmployee(other, f.e.id, P.Timestamp.of(0), P.Timestamp.of(2000))).toEqual([]);
    });
    it("有給付与・時間単位の取得・取消しを復元し、同じ付与日と二重取消しは競合する", async () => {
      const f = await fixture(),
        g = A.LeaveGrant.grant({
          id: A.LeaveGrantId.of(uuid()),
          tenantId: tenant,
          employeeId: f.e.id,
          date: f.e.hireDate,
          days: A.LeaveDays.of(10.5),
          expiresOn: day("2028-04-01"),
          source: A.LeaveGrantSource.of("manual"),
          attendance: A.AttendanceRatio.of(8, 10),
          createdAt: now,
        });
      const r = request(f.e, A.RequestPayload.leave(day("2026-04-02"), A.LeaveUnit.of("hours"), A.LeaveHours.of(2)), 1);
      r.approve({ by: user(), comment: null, now: later });
      const u = A.LeaveUsage.take({
        id: A.LeaveUsageId.of(uuid()),
        tenantId: tenant,
        employeeId: f.e.id,
        date: r.payload.date,
        unit: A.LeaveUnit.of("hours"),
        hours: A.LeaveHours.of(2),
        origin: A.LeaveOrigin.of("request"),
        requestId: r.id,
        createdAt: now,
      });
      const tx = uow.begin();
      tx.leaveGrants.add(g);
      tx.requests.add(r);
      tx.leaveUsages.add(u);
      await tx.commit();
      expect((await tx.leaveGrants.listByEmployee(tenant, f.e.id))[0]!.attendance!.rate).toBe(0.8);
      const x = uow.begin(),
        y = uow.begin(),
        a = (await x.leaveUsages.findById(tenant, u.id))!,
        b = (await y.leaveUsages.findById(tenant, u.id))!;
      expect(a.hours!.value).toBe(2);
      a.cancel(later);
      b.cancel(later);
      x.leaveUsages.saveCancellation(a);
      y.leaveUsages.saveCancellation(b);
      await x.commit();
      await expect(y.commit()).rejects.toThrow(P.ConflictError);
      expect((await x.leaveUsages.listByEmployee(tenant, f.e.id))[0]!.isActive).toBe(false);
      expect(await x.leaveUsages.findById(other, u.id)).toBeNull();
      const dup = uow.begin();
      dup.leaveGrants.add(g);
      await expect(dup.commit()).rejects.toThrow(P.ConflictError);
    });
    it("締め・解除・締め直しを追記し、以前の集計の写しも残し、同時の締めは競合する", async () => {
      const f = await fixture(),
        p = A.ClosingPeriod.open({ id: A.ClosingPeriodId.of(uuid()), tenantId: tenant, workplaceId: f.w.id, month }),
        tx = uow.begin();
      tx.closingPeriods.add(p);
      await tx.commit();
      const x = uow.begin(),
        y = uow.begin(),
        a = (await x.closingPeriods.find(tenant, f.w.id, month))!,
        b = (await y.closingPeriods.find(tenant, f.w.id, month))!;
      a.close({ by: user(), now });
      b.close({ by: user(), now });
      x.closingPeriods.update(a);
      y.closingPeriods.update(b);
      x.closingPeriods.addSnapshots(tenant, [
        A.ClosingSnapshot.take({
          period: a,
          employeeId: f.e.id,
          totals: zeroTotals(),
          engineVersion: A.EngineVersion.of("0.3.0"),
        }),
      ]);
      await x.commit();
      await expect(y.commit()).rejects.toThrow(P.ConflictError);
      const next = uow.begin(),
        loaded = (await next.closingPeriods.find(tenant, f.w.id, month))!;
      expect(loaded.isClosed).toBe(true);
      loaded.reopen({ by: user(), reason: A.Reason.of("再集計"), now: later });
      loaded.close({ by: user(), now: later });
      next.closingPeriods.update(loaded);
      next.closingPeriods.addSnapshots(tenant, [
        A.ClosingSnapshot.take({
          period: loaded,
          employeeId: f.e.id,
          totals: zeroTotals(),
          engineVersion: A.EngineVersion.of("0.3.1"),
        }),
      ]);
      await next.commit();
      expect((await next.closingPeriods.find(tenant, f.w.id, month))!.events.map((e) => e.kind.value)).toEqual([
        "close",
        "reopen",
        "close",
      ]);
      expect((await next.closingPeriods.listSnapshots(tenant, p.id, 1))[0]!.engineVersion.value).toBe("0.3.0");
      expect((await next.closingPeriods.listSnapshots(tenant, p.id, 3))[0]!.engineVersion.value).toBe("0.3.1");
      expect(await next.closingPeriods.listSnapshots(other, p.id, 1)).toEqual([]);
      expect(await next.closingPeriods.find(other, f.w.id, month)).toBeNull();
    });
    it("フレックスの締め集計を復元し、清算期間の所定総枠と後続月用の月集計を失わない", async () => {
      const f = await fixture();
      const period = A.ClosingPeriod.open({
        id: A.ClosingPeriodId.of(uuid()),
        tenantId: tenant,
        workplaceId: f.w.id,
        month,
      });
      period.close({ by: user(), now });
      const flex = A.FlexClosingSummary.of({
        actualSeconds: 0,
        leaveSeconds: 0,
        legalFrameSeconds: 600,
        contractSeconds: 500,
        settlementContractSeconds: 1500,
        monthlyAverageFrameSeconds: 700,
        withinStatutoryExcessSeconds: 0,
        shortageSeconds: 0,
        settlementClosed: false,
        summary: {
          actualSeconds: 0,
          leaveSeconds: 0,
          legalFrameSeconds: 600,
          contractSeconds: 500,
          overtimeSeconds: 0,
        },
      });
      const tx = uow.begin();
      tx.closingPeriods.add(period);
      tx.closingPeriods.addSnapshots(tenant, [
        A.ClosingSnapshot.take({
          period,
          employeeId: f.e.id,
          totals: zeroTotals(),
          engineVersion: A.EngineVersion.of("0.5.0"),
          flex,
        }),
      ]);
      await tx.commit();
      const restored = await uow.begin().closingPeriods.listSnapshots(tenant, period.id, 1);
      expect(restored[0]?.flex?.toJSON()).toEqual(flex.toJSON());
    });
    it("36協定は届出後に変更できず、指摘の重複と二重通知を防ぐ", async () => {
      const f = await fixture(),
        limits = A.OvertimeLimits.of({
          generalMonthly: A.WorkDuration.ofHours(45),
          generalAnnual: A.WorkDuration.ofHours(360),
          special: {
            monthlyWithHoliday: A.WorkDuration.ofHours(80),
            annual: A.WorkDuration.ofHours(600),
            maxMonthsOverGeneral: 6,
          },
          yearlyVariable: false,
        }),
        a = A.OvertimeAgreement.draft({
          id: A.Agreement36Id.of(uuid()),
          tenantId: tenant,
          workplaceId: f.w.id,
          periodStart: f.e.hireDate,
          limits,
          now,
        }),
        tx = uow.begin();
      tx.overtimeAgreements.add(a);
      await tx.commit();
      const next = uow.begin(),
        v = (await next.overtimeAgreements.findById(tenant, a.id))!;
      expect(v.toEngine()).toEqual(a.toEngine());
      v.file(day("2026-03-20"), later);
      next.overtimeAgreements.update(v);
      await next.commit();
      expect((await next.overtimeAgreements.listByWorkplace(tenant, f.w.id))[0]!.filedOn!.value).toBe("2026-03-20");
      expect(await next.overtimeAgreements.findById(other, a.id)).toBeNull();
      const f1 = A.OvertimeFinding.detect({
          id: A.Agreement36FindingId.of(uuid()),
          tenantId: tenant,
          agreementId: a.id,
          employeeId: f.e.id,
          finding: {
            code: "approaching_monthly",
            severity: "warning",
            periodStart: "2026-04-01",
            detail: { limit: 45 },
          },
          now,
        }),
        store = uow.begin();
      store.overtimeFindings.add(f1);
      await store.commit();
      const dup = uow.begin();
      dup.overtimeFindings.add(
        A.OvertimeFinding.detect({
          id: A.Agreement36FindingId.of(uuid()),
          tenantId: tenant,
          agreementId: a.id,
          employeeId: f.e.id,
          finding: {
            code: "approaching_monthly",
            severity: "warning",
            periodStart: "2026-04-01",
            detail: { limit: 45 },
          },
          now,
        }),
      );
      await expect(dup.commit()).rejects.toThrow(P.ConflictError);
      const x = uow.begin(),
        y = uow.begin(),
        v1 = (await x.overtimeFindings.listUnnotified(tenant)).find((item) => item.id.equals(f1.id))!,
        v2 = (await y.overtimeFindings.listUnnotified(tenant)).find((item) => item.id.equals(f1.id))!;
      v1.markNotified(later);
      v2.markNotified(later);
      x.overtimeFindings.saveNotified(v1);
      y.overtimeFindings.saveNotified(v2);
      await x.commit();
      await expect(y.commit()).rejects.toThrow(P.ConflictError);
      expect((await x.overtimeFindings.listUnnotified(tenant)).some((item) => item.id.equals(f1.id))).toBe(false);
    });
    it("全ての版付き集約は古い版の更新を拒否する", async () => {
      const f = await fixture(),
        seed = uow.begin();
      seed.employmentHistories.add(
        P.EmploymentHistory.start({
          employeeId: f.e.id,
          tenantId: tenant,
          hireDate: f.e.hireDate,
          terms: terms(f),
          now,
        }),
      );
      seed.attendanceAssignments.add(
        A.AttendanceAssignment.start({
          employeeId: f.e.id,
          tenantId: tenant,
          effectiveFrom: f.e.hireDate,
          terms: assignmentTerms(f.s),
          now,
        }),
      );
      seed.workRules.add(
        A.WorkRule.start({
          workplaceId: f.w.id,
          tenantId: tenant,
          effectiveFrom: f.e.hireDate,
          terms: ruleTerms(),
          now,
        }),
      );
      seed.holidayCalendars.add(
        A.HolidayCalendar.start({
          workplaceId: f.w.id,
          tenantId: tenant,
          effectiveFrom: f.e.hireDate,
          pattern: A.HolidayPattern.of(A.DaysOfWeek.of([0, 6]), true),
          now,
        }),
      );
      seed.personnelRecords.add(P.PersonnelRecord.create({ employeeId: f.e.id, tenantId: tenant, now }));
      await seed.commit();
      const changes: ((tx: AttendanceUnitOfWork) => Promise<void>)[] = [
        async (tx) => {
          const value = (await tx.workplaces.findById(tenant, f.w.id))!;
          value.rename(P.WorkplaceName.of("変更"), later);
          tx.workplaces.update(value);
        },
        async (tx) => {
          const value = (await tx.departments.findById(tenant, f.d.id))!;
          value.rename(P.DepartmentName.of("変更"), later);
          tx.departments.update(value);
        },
        async (tx) => {
          const value = (await tx.personnelRecords.findByEmployee(tenant, f.e.id))!;
          value.update({ address: P.PostalAddress.of("変更住所") }, later);
          tx.personnelRecords.update(value);
        },
        async (tx) => {
          const value = (await tx.employmentHistories.findByEmployee(tenant, f.e.id))!;
          value.change(day("2026-05-01"), terms(f), later);
          tx.employmentHistories.update(value);
        },
        async (tx) => {
          const value = (await tx.workSystems.findById(tenant, f.s.id))!;
          value.rename(A.WorkSystemName.of("変更"), later);
          tx.workSystems.update(value);
        },
        async (tx) => {
          const value = (await tx.attendanceAssignments.findByEmployee(tenant, f.e.id))!;
          value.change(day("2026-05-01"), assignmentTerms(f.s), later);
          tx.attendanceAssignments.update(value);
        },
        async (tx) => {
          const value = (await tx.workRules.findByWorkplace(tenant, f.w.id))!;
          value.revise(day("2026-05-01"), ruleTerms(), later);
          tx.workRules.update(value);
        },
        async (tx) => {
          const value = (await tx.holidayCalendars.findByWorkplace(tenant, f.w.id))!;
          value.revise(day("2026-05-01"), A.HolidayPattern.of(A.DaysOfWeek.of([0]), false), later);
          tx.holidayCalendars.update(value);
        },
      ];
      for (const stage of changes) {
        const x = uow.begin(),
          y = uow.begin();
        await Promise.all([stage(x), stage(y)]);
        const results = await Promise.allSettled([x.commit(), y.commit()]);
        expect(results.filter((v) => v.status === "fulfilled")).toHaveLength(1);
        for (const rejected of results.filter((v) => v.status === "rejected"))
          expect(rejected.reason).toBeInstanceOf(P.ConflictError);
      }
    });
    it("締めの読取り後に締められていたら、同じ作業単位の勤怠変更も取り消す", async () => {
      const f = await fixture(),
        p = A.ClosingPeriod.open({ id: A.ClosingPeriodId.of(uuid()), tenantId: tenant, workplaceId: f.w.id, month }),
        seed = uow.begin();
      seed.closingPeriods.add(p);
      await seed.commit();
      const edit = uow.begin(),
        close = uow.begin(),
        observed = (await edit.closingPeriods.find(tenant, f.w.id, month))!,
        closing = (await close.closingPeriods.find(tenant, f.w.id, month))!;
      const punch = A.PunchEvent.record({
        id: A.PunchEventId.of(uuid()),
        tenantId: tenant,
        employeeId: f.e.id,
        kind: A.PunchKind.of("clock_in"),
        occurredAt: now,
        recordedAt: now,
        source: A.PunchSource.of("web"),
      });
      edit.punches.add(punch);
      edit.closingPeriods.guardOpen(observed);
      audit(edit, tenant, punch);
      closing.close({ by: user(), now: later });
      close.closingPeriods.update(closing);
      await close.commit();
      await expect(edit.commit()).rejects.toThrow(P.ConflictError);
      expect(await edit.punches.listByEmployee(tenant, f.e.id, P.Timestamp.of(0), later)).toEqual([]);
      const saved = (await edit.closingPeriods.find(tenant, f.w.id, month))!;
      expect(() => edit.closingPeriods.guardOpen(saved)).toThrow(/period_closed/);
    });
    it("却下・取下げを保存し、確定済みの申請には判断を加えられない", async () => {
      const f = await fixture(),
        rejected = request(f.e),
        withdrawn = request(f.e),
        seed = uow.begin();
      seed.requests.add(rejected);
      seed.requests.add(withdrawn);
      await seed.commit();
      const tx = uow.begin(),
        r = (await tx.requests.findById(tenant, rejected.id))!,
        w = (await tx.requests.findById(tenant, withdrawn.id))!;
      r.reject({ by: user(), comment: A.Comment.of("対象外"), now: later });
      w.withdraw({ by: w.requestedBy, now: later });
      tx.requests.update(r);
      tx.requests.update(w);
      await tx.commit();
      expect((await tx.requests.findById(tenant, r.id))!.status.value).toBe("rejected");
      expect((await tx.requests.findById(tenant, w.id))!.status.value).toBe("withdrawn");
    });
    it("別の部署を動かす同時操作でも木を循環させられない", async () => {
      const f = await fixture(),
        second = P.Department.create({
          id: P.DepartmentId.of(uuid()),
          tenantId: tenant,
          name: P.DepartmentName.of("別部署"),
          parent: null,
          tree: P.DepartmentTree.of([]),
          now,
        }),
        seed = uow.begin();
      seed.departments.add(second);
      await seed.commit();
      const x = uow.begin(),
        y = uow.begin(),
        a = (await x.departments.findById(tenant, f.d.id))!,
        b = (await y.departments.findById(tenant, second.id))!,
        tree = P.DepartmentTree.of(await x.departments.listByTenant(tenant));
      a.moveUnder(b, tree, later);
      b.moveUnder(a, tree, later);
      x.departments.update(a);
      y.departments.update(b);
      const results = await Promise.allSettled([x.commit(), y.commit()]);
      expect(results.filter((v) => v.status === "fulfilled")).toHaveLength(1);
      for (const rejected of results.filter((item) => item.status === "rejected"))
        expect(rejected.reason).toMatchObject({ message: expect.stringMatching(/departments_tree/) });
      const saved = await x.departments.listByTenant(tenant);
      expect(() => P.DepartmentTree.of(saved)).not.toThrow();
    });
    it("置換先のシフトが欠けていれば、旧シフトの更新も取り消す", async () => {
      const f = await fixture(),
        s = A.ShiftAssignment.assign({
          id: A.ShiftAssignmentId.of(uuid()),
          tenantId: tenant,
          employeeId: f.e.id,
          date: f.e.hireDate,
          schedule: work,
          createdAt: now,
        }),
        seed = uow.begin();
      seed.shifts.add(s);
      await seed.commit();
      const tx = uow.begin(),
        saved = (await tx.shifts.findById(tenant, s.id))!;
      saved.supersede({ id: A.ShiftAssignmentId.of(uuid()), schedule: null, now: later });
      tx.shifts.markSuperseded(saved);
      await expect(tx.commit()).rejects.toThrow(/foreign key/i);
      expect((await tx.shifts.findById(tenant, s.id))!.isCurrent).toBe(true);
    });
    it.runIf(options.rls === true)(
      "PostgreSQL の RLS は新しいすべての表を、WHERE の指定が無くても分離する",
      async () => {
        for (const table of [
          "workplaces",
          "departments",
          "employee_personnel",
          "employment_histories",
          "employment_terms",
          "attendance_assignment_histories",
          "attendance_assignments",
          "work_systems",
          "work_system_versions",
          "work_rule_histories",
          "work_rules",
          "holiday_calendar_histories",
          "holiday_calendars",
          "calendar_overrides",
          "shift_assignments",
          "requests",
          "request_corrections",
          "request_decisions",
          "punch_events",
          "leave_grants",
          "leave_usages",
          "closing_periods",
          "closing_events",
          "closing_results",
          "agreements36",
          "agreement36_findings",
        ]) {
          for (const t of [tenant, other]) {
            const rows = await h.executor.read({ tenantId: t.value }, `SELECT DISTINCT tenant_id FROM ${table}`, []);
            expect(
              rows.every((row) => row.tenant_id === t.value),
              table,
            ).toBe(true);
          }
          expect(await h.executor.read(null, `SELECT tenant_id FROM ${table}`, []), table).toEqual([]);
        }
        await expect(
          h.executor.commit({ tenantId: tenant.value }, [
            {
              sql: "INSERT INTO workplaces (id,tenant_id,name,special_measure,timezone,version,created_at,updated_at) VALUES (?,?,'x',0,'Asia/Tokyo',1,100,100)",
              params: [uuid(), other.value],
            },
          ]),
        ).rejects.toThrow(/row.level security/i);
      },
    );
    it("テナントをまたぐ参照と複数テナントの同時書込みを拒否する", async () => {
      const a = await fixture(),
        b = await fixture(other);
      const h1 = P.EmploymentHistory.start({
        employeeId: a.e.id,
        tenantId: tenant,
        hireDate: a.e.hireDate,
        terms: { ...terms(a), workplaceId: b.w.id },
        now,
      });
      const tx = uow.begin();
      tx.employmentHistories.add(h1);
      await expect(tx.commit()).rejects.toThrow(/foreign key/i);
      expect(await uow.begin().employmentHistories.findByEmployee(tenant, a.e.id)).toBeNull();
      const mixed = uow.begin();
      a.w.rename(P.WorkplaceName.of("A"), later);
      b.w.rename(P.WorkplaceName.of("B"), later);
      mixed.workplaces.update(a.w);
      mixed.workplaces.update(b.w);
      await expect(mixed.commit()).rejects.toThrow(/exactly one tenant/);
      expect((await uow.begin().workplaces.findById(tenant, a.w.id))!.name.value).toBe("本社");
    });
  });
}
