import { createAttendance, createLaborRecords, createSupportedScope } from "@kumibase/attendance-application";
import * as A from "@kumibase/attendance-domain";
import { atLocalTime, localDateOf } from "@kumibase/datetime";
import { absencePolicy, createJpRules, isNationalHoliday } from "@kumibase/jp";
import type { Actor } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { BusinessHarness } from "./business-testing.ts";
import { createPersonnelCipher } from "./personnel-cipher.ts";
import { createSqlUnitOfWorkFactory } from "./unit-of-work.ts";

type AgreementConditions = A.AgreementConditionsRecord["conditions"];
const uuid = () => crypto.randomUUID();
const date = (value: string) => P.CalendarDate.of(value);
const instant = (value: string, hour: number) => atLocalTime(value, hour * 3600, 32400);
const workDay = "2026-04-01";

/** Independent public-use-case contract, run against each real SQL adapter. */
export function defineAttendanceOperationsContract(name: string, makeHarness: () => Promise<BusinessHarness>): void {
  describe(`勤怠修正・締めの業務契約(${name})`, () => {
    let harness: BusinessHarness;
    let factory: ReturnType<typeof createSqlUnitOfWorkFactory>;
    let attendance: ReturnType<typeof createAttendance>;
    let seconds = instant(workDay, 9);
    const tenant = P.TenantId.of(uuid()),
      otherTenant = P.TenantId.of(uuid());
    const makeActor = (t: P.TenantId, employee: P.EmployeeId | null, roles: string[]): Actor => {
      const userId = P.UserId.of(uuid());
      return {
        userId,
        email: P.EmailAddress.of("operation-test@example.com"),
        membership: P.Membership.create({
          id: P.MembershipId.of(uuid()),
          tenantId: t,
          userId,
          kind: P.MembershipKind.of(employee ? "employee" : "external"),
          employeeId: employee,
          roles: P.RoleSet.of(roles),
          createdAt: P.Timestamp.of(seconds),
        }),
      };
    };
    beforeAll(async () => {
      harness = await makeHarness();
      factory = createSqlUnitOfWorkFactory(harness.executor, {
        personnelCipher: await createPersonnelCipher(new Uint8Array(32).fill(11)),
      });
      for (const t of [tenant, otherTenant]) {
        await harness.run("INSERT INTO tenants (id,name,enterprise_size,created_at) VALUES (?,?,'sme',100)", [
          t.value,
          "業務契約の会社",
        ]);
        const tx = factory.begin();
        tx.audit.startChain(t);
        await tx.commit();
      }
      attendance = createAttendance({
        uow: factory,
        clock: { now: () => seconds },
        ids: { next: uuid },
        time: { dateAt: (at) => localDateOf(at, 32400), offsetAt: () => 32400 },
        holidays: { isHoliday: (d) => isNationalHoliday(d.value) },
        rules: (p) => createJpRules(p).workingTime,
        operationRules: {
          annualLeave: (p) => createJpRules(p).annualLeave,
          overtime: (p) => createJpRules(p).overtimeLimits,
          absence: absencePolicy,
        },
      });
    }, 60_000);
    afterAll(async () => harness?.close());
    const fixture = async (hire = workDay, retire = workDay, closingDay = 0, partTime = false) => {
      seconds = instant(workDay, 9);
      const stamp = P.Timestamp.of(seconds),
        employee = P.Employee.register({
          id: P.EmployeeId.of(uuid()),
          tenantId: tenant,
          code: P.EmployeeCode.of(uuid().slice(0, 8)),
          name: P.PersonName.of("変更前の氏名"),
          nameKana: null,
          hireDate: date(hire),
          now: stamp,
        });
      employee.retire(date(retire), stamp);
      const workplace = P.Workplace.create({
        id: P.WorkplaceId.of(uuid()),
        tenantId: tenant,
        name: P.WorkplaceName.of("業務契約事業場"),
        specialMeasure: false,
        timeZone: P.TimeZone.tokyo(),
        now: stamp,
      });
      const system = A.WorkSystem.create({
        id: A.WorkSystemId.of(uuid()),
        tenantId: tenant,
        name: A.WorkSystemName.of("固定9時18時"),
        effectiveFrom: date(hire),
        definition: A.WorkSystemDefinition.fixed(
          A.DaySchedule.of({ start: 32400, end: partTime ? 61200 : 64800, breakSeconds: 3600 }),
          partTime
            ? Array.from({ length: 7 }, (_, day) => ({
                day,
                schedule: [1, 3, 4, 5].includes(day)
                  ? A.DaySchedule.of({ start: 32400, end: 61200, breakSeconds: 3600 })
                  : null,
              }))
            : null,
        ),
        now: stamp,
      });
      const employment = P.EmploymentHistory.start({
        employeeId: employee.id,
        tenantId: tenant,
        hireDate: date(hire),
        terms: {
          workplaceId: workplace.id,
          departmentId: null,
          jobTitle: P.JobTitle.of("開発"),
          employmentType: P.EmploymentType.of("regular"),
        },
        now: stamp,
      });
      const assignment = A.AttendanceAssignment.start({
        employeeId: employee.id,
        tenantId: tenant,
        effectiveFrom: date(hire),
        terms: A.AttendanceTerms.of({
          workSystemId: system.id,
          leaveGrantClass: A.LeaveGrantClass.of("full"),
          leaveGrantMethod: A.LeaveGrantMethod.hireDate(),
          weeklyWorkdays: A.WeeklyWorkdays.of(partTime ? 4 : 5),
          weeklyContractSeconds: partTime ? 28 * 3600 : null,
        }),
        now: stamp,
      });
      const rule = A.WorkRule.start({
        tenantId: tenant,
        workplaceId: workplace.id,
        effectiveFrom: date(hire),
        terms: {
          weekStart: A.DayOfWeek.of(1),
          closingDay: A.ClosingDay.of(closingDay),
          autoDeductBreak: false,
          legalHoliday: A.LegalHolidayRule.weekday(A.DayOfWeek.of(0)),
        },
        now: stamp,
      });
      const calendar = A.HolidayCalendar.start({
        tenantId: tenant,
        workplaceId: workplace.id,
        effectiveFrom: date(hire),
        pattern: A.HolidayPattern.of(A.DaysOfWeek.of([0, 6]), false),
        now: stamp,
      });
      const tx = factory.begin();
      const member = makeActor(tenant, employee.id, ["member"]),
        hr = makeActor(tenant, null, ["hr"]),
        approvers = [hr, ...Array.from({ length: 4 }, () => makeActor(tenant, null, ["hr"]))];
      tx.workplaces.add(workplace);
      tx.employees.add(employee);
      tx.workSystems.add(system);
      tx.employmentHistories.add(employment);
      tx.attendanceAssignments.add(assignment);
      tx.workRules.add(rule);
      tx.holidayCalendars.add(calendar);
      tx.memberships.add(member.membership);
      for (const approver of approvers) tx.memberships.add(approver.membership);
      await tx.commit();
      return {
        employee,
        workplace,
        system,
        member,
        selfManager: makeActor(tenant, employee.id, ["admin", "member"]),
        hr,
        approvers,
        foreign: makeActor(otherTenant, null, ["admin"]),
        input: { employeeId: employee.id.value, workplaceId: workplace.id.value, month: "2026-04" },
      };
    };
    type Fixture = Awaited<ReturnType<typeof fixture>>;
    const punch = async (f: Fixture, kind: string, hour: number, on = workDay) => {
      seconds = instant(on, hour);
      return attendance.punch(
        f.member,
        uuid(),
        { kind, source: "web", occurredAt: null, location: null },
        { ip: null, userAgent: "operations-contract" },
      );
    };
    const work = async (f: Fixture, finish = true) => {
      const original = [
        await punch(f, "clock_in", 9),
        await punch(f, "break_start", 12),
        await punch(f, "break_end", 13),
      ];
      if (finish) original.push(await punch(f, "clock_out", 18));
      seconds = instant("2026-04-02", 9);
      return original;
    };
    const requestOut = (f: Fixture, actor = f.member, steps = 1) =>
      attendance.operations.submit(actor, {
        employeeId: f.employee.id.value,
        date: workDay,
        type: "punch_correction",
        reason: "退勤打刻忘れを本人の勤務記録に基づき補正",
        steps,
        corrections: [{ target: null, kind: "clock_out", at: instant(workDay, 18) }],
      });
    const rawPunches = (f: Fixture) =>
      harness.executor.read(
        { tenantId: tenant.value },
        "SELECT * FROM punch_events WHERE tenant_id = ? AND employee_id = ? ORDER BY occurred_at,id",
        [tenant.value, f.employee.id.value],
      );
    const finishPeriod = () => {
      seconds = instant("2026-05-01", 9);
    };

    const companyConditions = (change: Partial<AgreementConditions> = {}): AgreementConditions => ({
      generalDailyOvertimeSeconds: 7200,
      specialDailyOvertimeSeconds: null,
      employeeIds: null,
      holidayWork: null,
      ...change,
    });
    const filedAgreement = (f: Fixture) =>
      attendance.operations.saveAgreement(f.hr, {
        workplaceId: f.workplace.id.value,
        periodStart: "2026-04-01",
        generalMonthly: 45 * 3600,
        generalAnnual: 360 * 3600,
        special: null,
        filedOn: workDay,
      });
    const saveConditions = (f: Fixture, agreementId: string, conditions = companyConditions()) =>
      attendance.agreementConditions.save(f.hr, agreementId, {
        expectedVersion: null,
        conditions,
        reference: "届出36協定の会社別条件原本",
        reason: "対象者・日・休日条件を転記照合",
      });
    const closeInput = (f: Fixture) => ({ ...f.input, laborHistoryReference: "入社前の他社を含む労働履歴を照合済み" });

    it("会社別36条件の設定は履歴・資料・理由を保持し、他者/他tenant・旧版・締め後変更を拒否する", async () => {
      const f = await fixture(),
        agreement = await filedAgreement(f),
        id = agreement.id;
      expect(await attendance.agreementConditions.get(f.hr, id)).toMatchObject({ current: null, history: [] });
      for (const actor of [f.member, f.foreign]) {
        const code = actor === f.member ? "forbidden" : "overtime_agreement_not_found";
        await expect(attendance.agreementConditions.get(actor, id)).rejects.toMatchObject({ code });
        await expect(
          attendance.agreementConditions.save(actor, id, {
            expectedVersion: null,
            conditions: companyConditions(),
            reference: "資料",
            reason: "初回",
          }),
        ).rejects.toMatchObject({ code });
      }
      await expect(
        attendance.agreementConditions.save(f.hr, id, {
          expectedVersion: null,
          conditions: companyConditions({ specialDailyOvertimeSeconds: 10800 }),
          reference: "資料",
          reason: "特別条項がない協定",
        }),
      ).rejects.toMatchObject({ code: "agreement_special_daily_requires_clause" });
      const one = await attendance.agreementConditions.save(f.hr, id, {
        expectedVersion: null,
        conditions: companyConditions(),
        reference: "資".repeat(1000),
        reason: "理".repeat(1000),
      });
      const two = await attendance.agreementConditions.save(f.hr, id, {
        expectedVersion: 1,
        conditions: companyConditions({ generalDailyOvertimeSeconds: 3600, employeeIds: [f.employee.id.value] }),
        reference: "原本2",
        reason: "1日上限を訂正",
      });
      expect(await attendance.agreementConditions.get(f.hr, id)).toEqual({
        agreementId: id,
        current: two,
        history: [one, two],
      });
      await expect(
        attendance.agreementConditions.save(f.hr, id, {
          expectedVersion: 1,
          conditions: companyConditions(),
          reference: "古い入力",
          reason: "上書き不可",
        }),
      ).rejects.toMatchObject({ code: "stale_version" });
      await work(f);
      finishPeriod();
      await attendance.operations.close(f.hr, closeInput(f));
      const exported = await attendance.operations.payroll(f.hr, { ...f.input, closingSeq: 1 });
      await expect(
        attendance.agreementConditions.save(f.hr, id, {
          expectedVersion: 2,
          conditions: companyConditions(),
          reference: "原本3",
          reason: "締め済み影響期間",
        }),
      ).rejects.toMatchObject({ code: "agreement_conditions_closed_period" });
      expect((await attendance.agreementConditions.get(f.hr, id)).history).toEqual([one, two]);
      const closing = await attendance.operations.closing(f.hr, f.input);
      await attendance.operations.reopen(f.hr, {
        ...f.input,
        expectedVersion: closing.version!,
        reason: "条件原本を再確認",
      });
      const three = await attendance.agreementConditions.save(f.hr, id, {
        expectedVersion: 2,
        conditions: companyConditions(),
        reference: "原本3",
        reason: "解除後に条件を訂正",
      });
      expect((await attendance.agreementConditions.get(f.hr, id)).history).toEqual([one, two, three]);
      expect(await attendance.operations.payroll(f.hr, { ...f.input, closingSeq: 1 })).toEqual(exported);
    }, 30_000);

    it("会社別36条件の同時設定は一方だけ確定し、失敗側の原本と監査を残さない", async () => {
      const f = await fixture(),
        agreement = await filedAgreement(f);
      const outcomes = await Promise.allSettled(
        [f.hr, f.approvers[1]!].map((actor, index) =>
          attendance.agreementConditions.save(actor, agreement.id, {
            expectedVersion: null,
            conditions: companyConditions(),
            reference: `同時資料${index}`,
            reason: "初回登録",
          }),
        ),
      );
      expect(outcomes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(outcomes.filter((r) => r.status === "rejected")).toHaveLength(1);
      expect((await attendance.agreementConditions.get(f.hr, agreement.id)).history).toHaveLength(1);
      expect(
        (await factory.begin().audit.listUnsealed(tenant, 1000)).filter(
          (r) =>
            r.action.value === "overtime_agreement.conditions" &&
            r.subject.value === `overtime_agreement:${agreement.id}`,
        ),
      ).toHaveLength(1);
    }, 30_000);

    it.each([7200, 7201])(
      "会社別36条件の日一般2時間と実績%s秒を正確に比較し、超過は例外記録を保持する",
      async (overtime) => {
        const f = await fixture(),
          punches = await work(f);
        const request = await attendance.operations.submit(f.member, {
          employeeId: f.employee.id.value,
          date: workDay,
          type: "punch_correction",
          reason: "原記録の終了時刻を照合",
          corrections: [{ target: punches[3]!.id, kind: "clock_out", at: instant(workDay, 18) + overtime }],
        });
        await attendance.operations.decide(f.hr, {
          requestId: request.id,
          expectedVersion: request.version,
          decision: "approve",
        });
        const agreement = await filedAgreement(f),
          record = await saveConditions(f, agreement.id);
        finishPeriod();
        expect((await attendance.monthly(f.member, f.input)).totals.overtimeSeconds).toBe(overtime);
        const initial = await Promise.allSettled([attendance.operations.close(f.hr, closeInput(f))]);
        expect(initial[0]).toMatchObject(
          overtime > 7200
            ? { status: "rejected", reason: { code: "agreement_conditions_review_required" } }
            : { status: "fulfilled", value: { isClosed: true } },
        );
        if (overtime > 7200)
          await attendance.operations.close(f.hr, {
            ...closeInput(f),
            reviewedViolationReason: "日別協定を超えた既発生実績として記録し是正を別途実施",
          });
        expect((await attendance.operations.closing(f.hr, f.input)).isClosed).toBe(true);
        const period = (await factory
          .begin()
          .closingPeriods.find(tenant, f.workplace.id, A.PayrollMonth.of("2026-04")))!;
        const [snapshot] = await factory.begin().closingPeriods.listSnapshots(tenant, period.id, 1);
        expect(snapshot!.report!.totals.overtimeSeconds).toBe(overtime);
        expect(JSON.parse(snapshot!.manifest!.data.inputData!)).toMatchObject({
          agreementConditions: record,
          closingReview: { issues: overtime > 7200 ? ["daily_over_agreement", "special_clause_limit_violation"] : [] },
        });
        expect((await attendance.operations.payroll(f.hr, f.input)).content.includes("daily_over_agreement")).toBe(
          overtime > 7200,
        );
      },
      30_000,
    );

    it("会社別36条件の日別特別値は発動証跡と事前の時系列が必要で、日だけの超過を月超過にしない", async () => {
      const f = await fixture();
      await punch(f, "clock_in", 9);
      await punch(f, "break_start", 12);
      await punch(f, "break_end", 13);
      await punch(f, "clock_out", 20);
      const agreement = await attendance.operations.saveAgreement(f.hr, {
        workplaceId: f.workplace.id.value,
        periodStart: workDay,
        filedOn: workDay,
        generalMonthly: 45 * 3600,
        generalAnnual: 360 * 3600,
        special: { monthlyWithHoliday: 99 * 3600, annual: 720 * 3600, maxMonthsOverGeneral: 0 },
      });
      await saveConditions(
        f,
        agreement.id,
        companyConditions({ generalDailyOvertimeSeconds: 3600, specialDailyOvertimeSeconds: 10800 }),
      );
      finishPeriod();
      await expect(attendance.operations.close(f.hr, closeInput(f))).rejects.toMatchObject({
        code: "agreement_conditions_review_required",
      });
      const activation = {
        employeeId: f.employee.id.value,
        periodStart: workDay,
        reference: "日別特別値の発動記録",
        temporaryReason: "突発的な設備故障への一時対応",
        procedureAt: instant(workDay, 8),
        procedureContent: "会社協定の労使協議と承諾",
        procedureParties: "労働者代表と事業主",
        healthMeasureReference: "健康福祉確保措置の実施票",
      };
      // 同日の時刻を日合計から推定して事前扱いしない。
      await expect(
        attendance.operations.close(f.hr, { ...closeInput(f), specialClauseActivations: [activation] }),
      ).rejects.toMatchObject({ code: "special_clause_review_required" });
      await attendance.operations.close(f.hr, {
        ...closeInput(f),
        specialClauseActivations: [{ ...activation, procedureAt: instant("2026-03-31", 15) }],
      });
      const period = (await factory.begin().closingPeriods.find(tenant, f.workplace.id, A.PayrollMonth.of("2026-04")))!;
      const [snapshot] = await factory.begin().closingPeriods.listSnapshots(tenant, period.id, 1);
      expect(snapshot!.report!.totals.overtimeSeconds).toBe(7200);
      expect(JSON.parse(snapshot!.manifest!.data.inputData!)).toMatchObject({
        closingReview: { issues: [] },
        specialClauseAssessment: {
          required: true,
          dailyExceeded: true,
          monthlyExceeded: false,
          annualExceeded: false,
          status: "documented",
          issues: [],
        },
      });
    }, 30_000);

    it("会社別36条件の対象者に含まれない実績は正常確定せず違反確認を保持する", async () => {
      const f = await fixture(),
        outside = await fixture(),
        punches = await work(f);
      const request = await attendance.operations.submit(f.member, {
        employeeId: f.employee.id.value,
        date: workDay,
        type: "punch_correction",
        reason: "1時間残業の原本",
        corrections: [{ target: punches[3]!.id, kind: "clock_out", at: instant(workDay, 19) }],
      });
      await attendance.operations.decide(f.hr, {
        requestId: request.id,
        expectedVersion: request.version,
        decision: "approve",
      });
      const agreement = await filedAgreement(f);
      await saveConditions(f, agreement.id, companyConditions({ employeeIds: [outside.employee.id.value] }));
      finishPeriod();
      await expect(attendance.operations.close(f.hr, closeInput(f))).rejects.toMatchObject({
        code: "agreement_conditions_review_required",
      });
      await attendance.operations.close(f.hr, {
        ...closeInput(f),
        reviewedViolationReason: "協定対象者外の既発生実績として是正確認",
      });
      const period = (await factory.begin().closingPeriods.find(tenant, f.workplace.id, A.PayrollMonth.of("2026-04")))!;
      const [snapshot] = await factory.begin().closingPeriods.listSnapshots(tenant, period.id, 1);
      expect(JSON.parse(snapshot!.manifest!.data.inputData!)).toMatchObject({
        closingReview: { issues: ["agreement_employee_not_covered", "special_clause_limit_violation"] },
      });
    }, 30_000);

    const holidayCases: readonly {
      label: string;
      holidayWork: AgreementConditions["holidayWork"];
      days: number;
      code: string | null;
    }[] = [
      { label: "休日不許可", holidayWork: null, days: 1, code: "holiday_work_not_permitted" },
      {
        label: "1日8時間/1日数/9時18時の境界ちょうど",
        holidayWork: { maxDaysPerMonth: 1, maxSecondsPerDay: 28800, windows: [{ start: 32400, end: 64800 }] },
        days: 1,
        code: null,
      },
      {
        label: "1日4時間を超える",
        holidayWork: { maxDaysPerMonth: 1, maxSecondsPerDay: 14400, windows: [{ start: 32400, end: 64800 }] },
        days: 1,
        code: "holiday_hours_over_agreement",
      },
      {
        label: "17時許可までに18時退勤",
        holidayWork: { maxDaysPerMonth: 1, maxSecondsPerDay: 28800, windows: [{ start: 32400, end: 61200 }] },
        days: 1,
        code: "holiday_time_outside_agreement",
      },
      {
        label: "1日数許可に日曜2回",
        holidayWork: { maxDaysPerMonth: 1, maxSecondsPerDay: 28800, windows: [{ start: 32400, end: 64800 }] },
        days: 2,
        code: "holiday_days_over_agreement",
      },
    ];
    it.each(holidayCases)(
      "会社別36条件の休日実区間・日数・時間を照合する: $label",
      async (test) => {
        const f = await fixture(workDay, test.days === 1 ? "2026-04-05" : "2026-04-12");
        const absence = (start: string, end: string) =>
          attendance.operations.recordAbsence(f.hr, {
            employeeId: f.employee.id.value,
            start,
            end,
            kind: "childcare",
            paid: false,
            companyDeemsAttendance: false,
            reference: "期間中休業確認",
            unit: "day",
            secondsPerDay: null,
          });
        await absence(workDay, "2026-04-04");
        if (test.days === 2) await absence("2026-04-06", "2026-04-11");
        for (const on of test.days === 1 ? ["2026-04-05"] : ["2026-04-05", "2026-04-12"]) {
          await punch(f, "clock_in", 9, on);
          await punch(f, "break_start", 12, on);
          await punch(f, "break_end", 13, on);
          await punch(f, "clock_out", 18, on);
        }
        const agreement = await filedAgreement(f);
        await saveConditions(f, agreement.id, companyConditions({ holidayWork: test.holidayWork }));
        finishPeriod();
        expect((await attendance.monthly(f.member, f.input)).totals.legalHolidaySeconds).toBe(test.days * 28800);
        const initial = await Promise.allSettled([attendance.operations.close(f.hr, closeInput(f))]);
        expect(initial[0]).toMatchObject(
          test.code
            ? { status: "rejected", reason: { code: "agreement_conditions_review_required" } }
            : { status: "fulfilled", value: { isClosed: true } },
        );
        if (test.code)
          await attendance.operations.close(f.hr, {
            ...closeInput(f),
            reviewedViolationReason: "休日の協定条件に反する既発生実績として記録",
          });
        const period = (await factory
          .begin()
          .closingPeriods.find(tenant, f.workplace.id, A.PayrollMonth.of("2026-04")))!;
        const [snapshot] = await factory.begin().closingPeriods.listSnapshots(tenant, period.id, 1);
        expect(snapshot!.totals.get("legalHolidaySeconds").seconds).toBe(test.days * 28800);
        expect(JSON.parse(snapshot!.manifest!.data.inputData!)).toMatchObject({
          closingReview: { issues: test.code ? [test.code, "special_clause_limit_violation"] : [] },
        });
      },
      30_000,
    );

    it("有効な別人承認者の人数を超える段数や承認者不在の申請を作成しない", async () => {
      const f = await fixture();
      seconds = instant("2026-04-02", 9);
      const tx = factory.begin();
      // Earlier feature fixtures share the tenant; isolate approval capacity from every prior active approver.
      for (const member of await tx.memberships.listByTenant(tenant)) {
        if (member.id.equals(f.member.membership.id) || member.id.equals(f.hr.membership.id) || !member.isActive)
          continue;
        member.suspend(f.hr.userId, P.Timestamp.of(seconds));
        tx.memberships.update(member);
      }
      const advisor = makeActor(tenant, null, ["advisor"]);
      tx.memberships.add(advisor.membership);
      await tx.commit();
      await expect(requestOut(f, f.member, 2)).rejects.toMatchObject({ code: "approval_route_unavailable" });
      expect(await attendance.operations.requests(f.member, f.employee.id.value)).toHaveLength(0);
      expect((await requestOut(f, f.member, 1)).status).toBe("pending");
      const noRoute = factory.begin();
      f.hr.membership.suspend(P.UserId.of(uuid()), P.Timestamp.of(seconds));
      noRoute.memberships.update(f.hr.membership);
      await noRoute.commit();
      await expect(requestOut(f)).rejects.toMatchObject({ code: "approval_route_unavailable" });
      expect(await attendance.operations.requests(f.member, f.employee.id.value)).toHaveLength(1);
    }, 30_000);

    it("月中の事業場異動者を転入先の締めから黙って除外しない", async () => {
      const moved = await fixture(workDay, "2026-04-02");
      const destination = await fixture();
      const tx = factory.begin(),
        history = (await tx.employmentHistories.findByEmployee(tenant, moved.employee.id))!;
      history.change(
        date("2026-04-02"),
        { ...history.termsOn(date(workDay))!, workplaceId: destination.workplace.id },
        P.Timestamp.of(seconds),
      );
      tx.employmentHistories.update(history);
      await tx.commit();
      await work(destination);
      finishPeriod();
      await expect(attendance.operations.close(destination.hr, destination.input)).rejects.toMatchObject({
        code: "workplace_change_requires_split",
      });
      expect((await attendance.operations.closing(destination.hr, destination.input)).isClosed).toBe(false);
      await expect(attendance.operations.payroll(destination.hr, destination.input)).rejects.toMatchObject({
        code: "period_not_closed",
      });
    }, 30_000);

    it("本人対象の代理申請も本人adminが自己承認できず他者だけが反映できる", async () => {
      const f = await fixture();
      await work(f, false);
      const request = await requestOut(f, f.hr);
      await expect(
        attendance.operations.decide(f.selfManager, {
          requestId: request.id,
          expectedVersion: request.version,
          decision: "approve",
        }),
      ).rejects.toMatchObject({ code: "self_approval" });
      expect((await rawPunches(f)).filter((p) => p.source === "correction")).toHaveLength(0);
      expect((await attendance.operations.requests(f.member, f.employee.id.value))[0]).toMatchObject({
        status: "pending",
        version: request.version,
        decisions: [],
      });
      await attendance.operations.decide(f.approvers[1]!, {
        requestId: request.id,
        expectedVersion: request.version,
        decision: "approve",
      });
      expect((await attendance.monthly(f.member, f.input)).totals.workedSeconds).toBe(28800);
    }, 30_000);

    it("[再監査] 全日と時間休業は両順序で重複を拒否し、取消理由を監査へ保持する", async () => {
      const input = (f: Fixture, unit: "day" | "hours") => ({
        employeeId: f.employee.id.value,
        start: workDay,
        end: workDay,
        kind: "child_nursing",
        paid: false,
        companyDeemsAttendance: false,
        reference: "本人申出資料",
        unit,
        secondsPerDay: unit === "hours" ? 3600 : null,
      });
      for (const firstUnit of ["day", "hours"] as const) {
        const f = await fixture();
        const initial = await attendance.operations.recordAbsence(f.hr, input(f, firstUnit));
        await expect(
          attendance.operations.recordAbsence(f.hr, input(f, firstUnit === "day" ? "hours" : "day")),
        ).rejects.toMatchObject({ code: "overlapping_absence" });
        expect(await attendance.operations.absences(f.hr, f.employee.id.value)).toHaveLength(1);
        await attendance.operations.cancelAbsence(f.hr, {
          employeeId: f.employee.id.value,
          id: initial.id,
          reason: "誤登録を根拠資料と照合して取消",
        });
        const events = await factory.begin().audit.listUnsealed(tenant, 1000);
        expect(
          events.some(
            (event) =>
              event.action.value === "absence.cancel_reason" &&
              event.data.value.absenceId === initial.id &&
              event.data.value.reason === "誤登録を根拠資料と照合して取消",
          ),
        ).toBe(true);
        await attendance.operations.recordAbsence(f.hr, input(f, firstUnit === "day" ? "hours" : "day"));
        expect(
          (await attendance.operations.absences(f.hr, f.employee.id.value)).filter((a) => a.cancelledAt === null),
        ).toHaveLength(1);
      }
    }, 30_000);

    it("[再監査] 休業取消の理由を原子的な監査へ残す", async () => {
      const f = await fixture();
      const a = await attendance.operations.recordAbsence(f.hr, {
        employeeId: f.employee.id.value,
        start: workDay,
        end: workDay,
        kind: "child_nursing",
        paid: false,
        companyDeemsAttendance: false,
        reference: "本人申出",
        unit: "day",
        secondsPerDay: null,
      });
      await attendance.operations.cancelAbsence(f.hr, {
        employeeId: f.employee.id.value,
        id: a.id,
        reason: "資料を再確認して取消",
      });
      const events = await factory.begin().audit.listUnsealed(tenant, 1000);
      expect(
        events.some(
          (event) =>
            event.action.value === "absence.cancel_reason" &&
            event.data.value.absenceId === a.id &&
            event.data.value.reason === "資料を再確認して取消",
        ),
      ).toBe(true);
    }, 30_000);

    it("[再監査] 利用条件の確認資料は管理者だけが読める", async () => {
      const f = await fixture();
      const scope = createSupportedScope({ uow: factory, clock: { now: () => seconds }, ids: { next: uuid } });
      await expect(scope.state(f.member, f.workplace.id.value)).rejects.toThrow(P.ForbiddenError);
      expect((await scope.state(f.hr, f.workplace.id.value)).confirmed).toBe(false);
    }, 30_000);

    it("[再監査] 固定8時間の時間年休協定を1日1時間と設定できない", async () => {
      const f = await fixture("2025-10-01", "2026-12-31");
      const input = {
        effectiveFrom: "2026-05-01",
        workSystemId: f.system.id.value,
        leaveGrantClass: "full",
        leaveGrantMethod: "hire_date",
        weeklyWorkdays: 5,
        expectedVersion: 1,
        hourlyLeaveAgreement: { reference: "労使協定", yearStartMonthDay: "04-01", hoursPerDay: 1, unitHours: 1 },
      };
      await expect(attendance.settings.setAssignment(f.hr, f.employee.id.value, input)).rejects.toMatchObject({
        code: "hourly_leave_hours_mismatch",
      });
      const saved = await attendance.settings.setAssignment(f.hr, f.employee.id.value, {
        ...input,
        hourlyLeaveAgreement: { ...input.hourlyLeaveAgreement, hoursPerDay: 8 },
      });
      expect(saved?.entries.at(-1)?.hourlyLeaveAgreement?.hoursPerDay).toBe(8);
    }, 30_000);

    it("[再監査] 旧原本の全日と時間休業の重複も警告し、理由付き締めを拒否する", async () => {
      const f = await fixture(),
        tx = factory.begin(),
        policy = absencePolicy("child_nursing", workDay, { paid: false, companyDeemsAttendance: false });
      for (const unit of ["day", "hours"] as const)
        tx.absences.add(
          A.AbsenceRecord.record({
            id: A.AbsenceRecordId.of(uuid()),
            tenantId: tenant,
            employeeId: f.employee.id,
            start: date(workDay),
            end: date(workDay),
            unit,
            secondsPerDay: unit === "hours" ? 3600 : null,
            policy: { ...policy, effectiveFrom: date(workDay), effectiveTo: null },
            reviewedBy: f.hr.userId,
            reviewedAt: P.Timestamp.of(seconds),
          }),
        );
      await tx.commit();
      finishPeriod();
      expect((await attendance.monthly(f.member, f.input)).warnings).toContainEqual({
        code: "overlapping_absence",
        date: workDay,
      });
      await expect(
        attendance.operations.close(f.hr, { ...f.input, reviewedViolationReason: "例外承認で通そうとしても不可" }),
      ).rejects.toMatchObject({ code: "attendance_requires_review" });
    }, 30_000);

    it("[再監査] 時間休業は所定1日8時間を超えて登録できず、同日の合計も超えない", async () => {
      const f = await fixture();
      const input = {
        employeeId: f.employee.id.value,
        start: workDay,
        end: workDay,
        kind: "child_nursing",
        paid: false,
        companyDeemsAttendance: false,
        reference: "時間休暇申出",
        unit: "hours" as const,
        secondsPerDay: 9 * 3600,
      };
      await expect(attendance.operations.recordAbsence(f.hr, input)).rejects.toMatchObject({
        code: "overlapping_absence",
      });
      await attendance.operations.recordAbsence(f.hr, { ...input, secondsPerDay: 5 * 3600 });
      await expect(
        attendance.operations.recordAbsence(f.hr, { ...input, secondsPerDay: 4 * 3600 }),
      ).rejects.toMatchObject({ code: "overlapping_absence" });
      expect(await attendance.operations.absences(f.hr, f.employee.id.value)).toHaveLength(1);
    }, 30_000);

    it("[再監査] 所定内8時間の実労働と時間休業の二重計上を検出して締めない", async () => {
      const f = await fixture();
      await work(f);
      await attendance.operations.recordAbsence(f.hr, {
        employeeId: f.employee.id.value,
        start: workDay,
        end: workDay,
        kind: "child_nursing",
        paid: false,
        companyDeemsAttendance: false,
        reference: "1時間の欠勤届",
        unit: "hours",
        secondsPerDay: 3600,
      });
      finishPeriod();
      expect((await attendance.monthly(f.member, f.input)).warnings.map((w) => w.code)).toContain(
        "absence_work_overlap",
      );
      await expect(
        attendance.operations.close(f.hr, { ...f.input, reviewedViolationReason: "実績照合せず通さない" }),
      ).rejects.toMatchObject({ code: "attendance_requires_review" });
      const valid = await fixture();
      await attendance.operations.recordAbsence(valid.hr, {
        employeeId: valid.employee.id.value,
        start: workDay,
        end: workDay,
        kind: "child_nursing",
        paid: false,
        companyDeemsAttendance: false,
        reference: "午後勤務4時間/休暇4時間",
        unit: "hours",
        secondsPerDay: 4 * 3600,
      });
      await punch(valid, "clock_in", 14);
      await punch(valid, "clock_out", 18);
      finishPeriod();
      expect((await attendance.monthly(valid.member, valid.input)).warnings).toEqual([]);
      expect((await attendance.operations.close(valid.hr, valid.input)).isClosed).toBe(true);
    }, 30_000);

    it("[再監査] 2023年中小60時間率改正を跨ぐ月度は確認理由があっても締めない", async () => {
      const f = await fixture("2023-03-16", "2023-03-16", 15);
      await attendance.operations.recordAbsence(f.hr, {
        employeeId: f.employee.id.value,
        start: "2023-03-16",
        end: "2023-03-16",
        kind: "childcare",
        paid: false,
        companyDeemsAttendance: false,
        reference: "全日在籍休業確認",
        unit: "day",
        secondsPerDay: null,
      });
      finishPeriod();
      const input = { ...f.input, month: "2023-04" };
      expect((await attendance.monthly(f.member, input)).warnings.map((w) => w.code)).toContain(
        "overtime_premium_transition_requires_review",
      );
      await expect(
        attendance.operations.close(f.hr, { ...input, reviewedViolationReason: "改正跨月の法的確認は未完了" }),
      ).rejects.toMatchObject({ code: "attendance_requires_review" });
      expect((await attendance.operations.closing(f.hr, input)).isClosed).toBe(false);
    }, 30_000);

    it("[再監査] 比例法定7日へ会社が10日付与しても5日取得義務と誤認しない", async () => {
      const f = await fixture("2025-10-01", workDay, 0, true);
      await attendance.operations.grant(f.hr, {
        employeeId: f.employee.id.value,
        date: workDay,
        days: 10,
        attended: 100,
        workdays: 100,
        reason: "法定7日へ会社有利の3日上乗せ",
      });
      const leave = await attendance.operations.leave(f.member, { employeeId: f.employee.id.value, asOf: workDay });
      expect(leave.balance).toEqual({ days: 10, hours: 0 });
      expect(leave.obligations).toMatchObject([{ required: 0, status: "not_applicable" }]);
    }, 30_000);

    it("[再監査] 所定枠との分類が未確認の遅出・遅退勤は確認理由でも締められない", async () => {
      const f = await fixture();
      await punch(f, "clock_in", 10);
      await punch(f, "break_start", 12);
      await punch(f, "break_end", 13);
      await punch(f, "clock_out", 19);
      finishPeriod();
      expect((await attendance.monthly(f.member, f.input)).warnings.map((w) => w.code)).toContain(
        "schedule_classification_requires_review",
      );
      await expect(
        attendance.operations.close(f.hr, { ...f.input, reviewedViolationReason: "分類の法的確認は未完了" }),
      ).rejects.toMatchObject({ code: "attendance_requires_review" });
      expect((await attendance.operations.closing(f.hr, f.input)).isClosed).toBe(false);
    }, 30_000);

    it("[再監査] 半日年休だけで残り半日の勤務記録が無い日は締めない", async () => {
      const f = await fixture("2025-10-01");
      await attendance.operations.grant(f.hr, {
        employeeId: f.employee.id.value,
        date: workDay,
        days: 10,
        attended: 100,
        workdays: 100,
        reason: "法定初回付与",
      });
      const request = await attendance.operations.submit(f.member, {
        employeeId: f.employee.id.value,
        date: workDay,
        type: "leave",
        unit: "half",
        reason: "午前半日年休",
      });
      await attendance.operations.decide(f.hr, {
        requestId: request.id,
        expectedVersion: request.version,
        decision: "approve",
      });
      finishPeriod();
      expect((await attendance.monthly(f.member, f.input)).warnings).toContainEqual({
        code: "missing_work_record",
        date: workDay,
      });
      await expect(attendance.operations.close(f.hr, f.input)).rejects.toMatchObject({
        code: "attendance_requires_review",
      });
      expect((await attendance.operations.closing(f.hr, f.input)).isClosed).toBe(false);
    }, 30_000);

    it("[再監査] 2時間単位協定では1時間申請・旧不適合申請の承認を拒否する", async () => {
      const f = await fixture("2025-10-01"),
        tx = factory.begin(),
        assignment = (await tx.attendanceAssignments.findByEmployee(tenant, f.employee.id))!;
      const previous = assignment.termsOn(date(workDay))!;
      assignment.change(
        date(workDay),
        A.AttendanceTerms.of({
          workSystemId: previous.workSystemId,
          leaveGrantClass: previous.leaveGrantClass,
          leaveGrantMethod: previous.leaveGrantMethod,
          weeklyWorkdays: previous.weeklyWorkdays,
          annualWorkdays: previous.annualWorkdays,
          weeklyContractSeconds: previous.weeklyContractSeconds,
          hourlyLeaveAgreement: A.HourlyLeaveAgreement.of({
            reference: "2時間単位の労使協定",
            yearStartMonthDay: "04-01",
            hoursPerDay: 8,
            unitHours: 2,
          }),
        }),
        P.Timestamp.of(seconds),
      );
      tx.attendanceAssignments.update(assignment);
      await tx.commit();
      await attendance.operations.grant(f.hr, {
        employeeId: f.employee.id.value,
        date: workDay,
        days: 10,
        attended: 100,
        workdays: 100,
        reason: "初回法定付与",
      });
      const input = {
        employeeId: f.employee.id.value,
        date: workDay,
        type: "leave" as const,
        unit: "hours",
        hours: 1,
        reason: "1時間年休申請",
      };
      await expect(attendance.operations.submit(f.member, input)).rejects.toMatchObject({
        code: "hourly_leave_unit_mismatch",
      });
      const old = A.AttendanceRequest.submit({
        id: A.AttendanceRequestId.of(uuid()),
        tenantId: tenant,
        employeeId: f.employee.id,
        requestedBy: f.member.userId,
        payload: A.RequestPayload.leave(date(workDay), A.LeaveUnit.of("hours"), A.LeaveHours.of(1)),
        reason: A.Reason.of("旧1時間申請"),
        requiredSteps: A.ApprovalSteps.of(1),
        now: P.Timestamp.of(seconds),
      });
      const add = factory.begin();
      add.requests.add(old);
      await add.commit();
      await expect(
        attendance.operations.decide(f.hr, { requestId: old.id.value, expectedVersion: 1, decision: "approve" }),
      ).rejects.toMatchObject({ code: "hourly_leave_unit_mismatch" });
      expect(await factory.begin().leaveUsages.listByEmployee(tenant, f.employee.id)).toHaveLength(0);
      const valid = await attendance.operations.submit(f.member, { ...input, hours: 2 });
      await attendance.operations.decide(f.hr, {
        requestId: valid.id,
        expectedVersion: valid.version,
        decision: "approve",
      });
      expect(
        (await factory.begin().leaveUsages.listByEmployee(tenant, f.employee.id)).map((u) => u.hours?.value),
      ).toEqual([2]);
    }, 30_000);

    it("[再監査] 旧協定の未確認単位を1時間と推測せず、日単位残高は閲覧できる", async () => {
      const f = await fixture("2025-10-01"),
        tx = factory.begin(),
        assignment = (await tx.attendanceAssignments.findByEmployee(tenant, f.employee.id))!;
      const previous = assignment.termsOn(date(workDay))!;
      assignment.change(
        date(workDay),
        A.AttendanceTerms.of({
          workSystemId: previous.workSystemId,
          leaveGrantClass: previous.leaveGrantClass,
          leaveGrantMethod: previous.leaveGrantMethod,
          weeklyWorkdays: previous.weeklyWorkdays,
          annualWorkdays: previous.annualWorkdays,
          weeklyContractSeconds: previous.weeklyContractSeconds,
          hourlyLeaveAgreement: A.HourlyLeaveAgreement.parse(
            JSON.stringify({ reference: "旧協定の単位を未確認", yearStartMonthDay: "04-01", hoursPerDay: 8 }),
          ),
        }),
        P.Timestamp.of(seconds),
      );
      tx.attendanceAssignments.update(assignment);
      await tx.commit();
      await attendance.operations.grant(f.hr, {
        employeeId: f.employee.id.value,
        date: workDay,
        days: 10,
        attended: 100,
        workdays: 100,
        reason: "初回法定付与",
      });
      expect(
        (await attendance.operations.leave(f.member, { employeeId: f.employee.id.value, asOf: workDay })).balance,
      ).toEqual({ days: 10, hours: 0 });
      await expect(
        attendance.operations.submit(f.member, {
          employeeId: f.employee.id.value,
          date: workDay,
          type: "leave",
          unit: "hours",
          hours: 1,
          reason: "未確認の時間申請",
        }),
      ).rejects.toMatchObject({ code: "hourly_leave_unit_requires_review" });
      const old = factory.begin();
      old.leaveUsages.add(
        A.LeaveUsage.take({
          id: A.LeaveUsageId.of(uuid()),
          tenantId: tenant,
          employeeId: f.employee.id,
          date: date(workDay),
          unit: A.LeaveUnit.of("hours"),
          hours: A.LeaveHours.of(1),
          origin: A.LeaveOrigin.of("planned"),
          requestId: null,
          createdAt: P.Timestamp.of(seconds),
        }),
      );
      await old.commit();
      await expect(attendance.monthly(f.member, f.input)).rejects.toMatchObject({
        code: "hourly_leave_unit_requires_review",
      });
      finishPeriod();
      await expect(attendance.operations.close(f.hr, f.input)).rejects.toMatchObject({
        code: "hourly_leave_unit_requires_review",
      });
    }, 30_000);

    it("[再監査] 36条件未設定は参照や例外理由で迂回できず、構造化設定後だけ条件内の実績を締める", async () => {
      const f = await fixture(),
        punches = await work(f);
      const request = await attendance.operations.submit(f.member, {
        employeeId: f.employee.id.value,
        date: workDay,
        type: "punch_correction",
        reason: "退勤原記録を照合",
        corrections: [{ target: punches[3]!.id, kind: "clock_out", at: instant(workDay, 19) }],
      });
      await attendance.operations.decide(f.hr, {
        requestId: request.id,
        expectedVersion: request.version,
        decision: "approve",
      });
      const agreement = await filedAgreement(f);
      finishPeriod();
      for (const extra of [
        {},
        { agreementDetailReference: "紙の参照だけ" },
        { agreementDetailReference: "紙の参照だけ", reviewedViolationReason: "例外理由でも未設定は不可" },
      ])
        await expect(attendance.operations.close(f.hr, { ...closeInput(f), ...extra })).rejects.toMatchObject({
          code: "agreement_conditions_required",
        });
      expect((await attendance.operations.closing(f.hr, f.input)).isClosed).toBe(false);
      const record = await saveConditions(f, agreement.id);
      expect((await attendance.operations.close(f.hr, closeInput(f))).isClosed).toBe(true);
      const closing = (await factory
        .begin()
        .closingPeriods.find(tenant, f.workplace.id, A.PayrollMonth.of("2026-04")))!;
      const [snapshot] = await factory.begin().closingPeriods.listSnapshots(tenant, closing.id, 1);
      expect(JSON.parse(snapshot!.manifest!.data.inputData!).agreementConditions).toEqual(record);
      expect(snapshot!.report?.totals.overtimeSeconds).toBe(3600);
    }, 30_000);

    it("[再監査] 翌月を表示日とする当月打刻訂正の未決申請も当月締めを止める", async () => {
      const f = await fixture(workDay, "2026-05-01");
      const punches = await work(f);
      await attendance.operations.recordAbsence(f.hr, {
        employeeId: f.employee.id.value,
        start: "2026-04-02",
        end: "2026-04-30",
        kind: "childcare",
        paid: false,
        companyDeemsAttendance: false,
        reference: "期間中休業の本人申出",
        unit: "day",
        secondsPerDay: null,
      });
      finishPeriod();
      const pending = await attendance.operations.submit(f.member, {
        employeeId: f.employee.id.value,
        date: "2026-05-01",
        type: "punch_correction",
        reason: "4月の退勤訂正を翌月に申請",
        corrections: [{ target: punches[3]!.id, kind: "clock_out", at: instant(workDay, 17) }],
      });
      expect(pending.status).toBe("pending");
      await expect(attendance.operations.close(f.hr, f.input)).rejects.toMatchObject({
        code: "pending_requests_in_period",
      });
      expect((await attendance.operations.closing(f.hr, f.input)).isClosed).toBe(false);
    }, 30_000);

    it("終日休業と年休の追加を両順序で拒否し旧二重データも警告で締めを止める", async () => {
      const first = await fixture("2025-10-01");
      const grant = (f: Fixture) =>
        attendance.operations.grant(f.hr, {
          employeeId: f.employee.id.value,
          date: workDay,
          days: 10,
          attended: 100,
          workdays: 100,
          reason: "法定付与条件を資料確認",
        });
      const absent = (f: Fixture) => ({
        employeeId: f.employee.id.value,
        start: workDay,
        end: workDay,
        kind: "childcare",
        paid: false,
        companyDeemsAttendance: false,
        reference: "休業届の確認資料",
        unit: "day" as const,
        secondsPerDay: null,
      });
      const requestLeave = (f: Fixture) =>
        attendance.operations.submit(f.member, {
          employeeId: f.employee.id.value,
          date: workDay,
          type: "leave",
          unit: "day",
          reason: "年休の取得申請",
        });
      await grant(first);
      await attendance.operations.recordAbsence(first.hr, absent(first));
      const pending = await requestLeave(first);
      await expect(
        attendance.operations.decide(first.hr, {
          requestId: pending.id,
          expectedVersion: pending.version,
          decision: "approve",
        }),
      ).rejects.toMatchObject({ code: "absence_leave_overlap" });
      expect(
        (await attendance.operations.leave(first.member, { employeeId: first.employee.id.value, asOf: workDay }))
          .balance,
      ).toEqual({ days: 10, hours: 0 });
      const second = await fixture("2025-10-01");
      await grant(second);
      const approved = await requestLeave(second);
      await attendance.operations.decide(second.hr, {
        requestId: approved.id,
        expectedVersion: approved.version,
        decision: "approve",
      });
      await expect(attendance.operations.recordAbsence(second.hr, absent(second))).rejects.toMatchObject({
        code: "absence_leave_overlap",
      });
      expect(await attendance.operations.absences(second.hr, second.employee.id.value)).toHaveLength(0);
      const old = factory.begin(),
        policy = absencePolicy("childcare", workDay, { paid: false, companyDeemsAttendance: false });
      old.absences.add(
        A.AbsenceRecord.record({
          id: A.AbsenceRecordId.of(uuid()),
          tenantId: tenant,
          employeeId: second.employee.id,
          start: date(workDay),
          end: date(workDay),
          unit: "day",
          secondsPerDay: null,
          policy: { ...policy, effectiveFrom: date(workDay), effectiveTo: null },
          reviewedBy: second.hr.userId,
          reviewedAt: P.Timestamp.of(seconds),
        }),
      );
      await old.commit();
      finishPeriod();
      expect((await attendance.monthly(second.member, second.input)).warnings.map((w) => w.code)).toContain(
        "absence_leave_overlap",
      );
      await expect(
        attendance.operations.close(second.hr, { ...second.input, reviewedViolationReason: "旧データを確認" }),
      ).rejects.toMatchObject({ code: "attendance_requires_review" });
    }, 30_000);

    it("事業場の適用条件確認は全条件・管理権限を要し撤回後は打刻と締めを停止する", async () => {
      const f = await fixture();
      const deps = { uow: factory, clock: { now: () => seconds }, ids: { next: uuid } };
      const scope = createSupportedScope(deps);
      const withScope = (supportedScope: ReturnType<typeof createSupportedScope>) =>
        createAttendance({
          ...deps,
          supportedScope,
          time: { dateAt: (at) => localDateOf(at, 32400), offsetAt: () => 32400 },
          holidays: { isHoliday: (d) => isNationalHoliday(d.value) },
          rules: (p) => createJpRules(p).workingTime,
          operationRules: {
            annualLeave: (p) => createJpRules(p).annualLeave,
            overtime: (p) => createJpRules(p).overtimeLimits,
            absence: absencePolicy,
          },
        });
      const guarded = withScope(scope);
      const input = {
        workplaceId: f.workplace.id.value,
        conditions: {
          generalIndustry: true,
          ordinaryWorkers: true,
          noOtherEmployerHours: true,
          weeklyHoliday: true,
          hireDateLeave: true,
        },
        reference: "対象業種・労働者・副業・休日・付与方式の確認資料",
        idempotencyKey: uuid(),
      };
      expect((await scope.state(f.hr, input.workplaceId)).confirmed).toBe(false);
      await expect(
        guarded.punch(
          f.member,
          uuid(),
          { kind: "clock_in", source: "web", occurredAt: null, location: null },
          { ip: null, userAgent: "scope-contract" },
        ),
      ).rejects.toMatchObject({ code: "supported_scope_confirmation_required" });
      await expect(
        scope.record(f.hr, { ...input, conditions: { ...input.conditions, ordinaryWorkers: false } }),
      ).rejects.toMatchObject({ code: "unsupported_company_scope" });
      await expect(scope.record(f.member, input)).rejects.toMatchObject({ code: "forbidden" });
      await expect(scope.state(f.foreign, input.workplaceId)).rejects.toMatchObject({ code: "workplace_not_found" });
      const revision = await factory.begin().revision.read(tenant);
      expect((await scope.record(f.hr, input)).confirmed).toBe(true);
      expect(await factory.begin().revision.read(tenant)).toBe(revision + 1);
      expect((await scope.record(f.hr, input)).confirmed).toBe(true);
      expect(await factory.begin().revision.read(tenant)).toBe(revision + 1);
      await expect(scope.record(f.hr, { ...input, reference: "別確認資料" })).rejects.toMatchObject({
        code: "idempotency_key_reused",
      });
      let revokeAfterRead = true;
      const raced = withScope({
        ...scope,
        async require(actor, workplaceId) {
          const result = await scope.require(actor, workplaceId);
          if (revokeAfterRead) {
            revokeAfterRead = false;
            await scope.record(f.hr, {
              ...input,
              revoke: true,
              reference: "読取後commit前に保留",
              idempotencyKey: uuid(),
            });
          }
          return result;
        },
      });
      await expect(
        raced.punch(
          f.member,
          uuid(),
          { kind: "clock_in", source: "web", occurredAt: null, location: null },
          { ip: null, userAgent: "scope-race" },
        ),
      ).rejects.toMatchObject({ code: "supported_scope_confirmation_required" });
      expect(await rawPunches(f)).toHaveLength(0);
      await scope.record(f.hr, { ...input, idempotencyKey: uuid() });
      await guarded.punch(
        f.member,
        uuid(),
        { kind: "clock_in", source: "web", occurredAt: null, location: null },
        { ip: null, userAgent: "scope-contract" },
      );
      await punch(f, "break_start", 12);
      await punch(f, "break_end", 13);
      await punch(f, "clock_out", 18);
      await scope.record(f.hr, { ...input, revoke: true, reference: "適用条件の再確認中", idempotencyKey: uuid() });
      expect((await scope.state(f.hr, input.workplaceId)).confirmed).toBe(false);
      await expect(
        guarded.punch(
          f.member,
          uuid(),
          { kind: "clock_in", source: "web", occurredAt: null, location: null },
          { ip: null, userAgent: "scope-contract" },
        ),
      ).rejects.toMatchObject({ code: "supported_scope_confirmation_required" });
      finishPeriod();
      await expect(guarded.operations.close(f.hr, f.input)).rejects.toMatchObject({
        code: "supported_scope_confirmation_required",
      });
      expect((await guarded.operations.closing(f.hr, f.input)).isClosed).toBe(false);
      await scope.record(f.hr, { ...input, reference: "再確認済み", idempotencyKey: uuid() });
      expect((await guarded.operations.close(f.hr, f.input)).isClosed).toBe(true);
    }, 30_000);

    it("労働条件の交付本人受領と保全追加解除を監査に永続化し再送で重複しない", async () => {
      const f = await fixture();
      const records = createLaborRecords({
        uow: factory,
        clock: { now: () => seconds },
        ids: { next: uuid },
        retentionPolicy: P.RecordRetentionPolicy.of(P.RetentionYears.of(5), P.RetentionYears.of(5)),
      });
      const input = {
        employeeId: f.employee.id.value,
        documentReference: "契約保管庫/2026/1",
        documentHash: "a".repeat(64),
        deliveredOn: workDay,
        method: "paper" as const,
        idempotencyKey: uuid(),
      };
      const [first, replay] = await Promise.all([
        records.recordDelivery(f.hr, input),
        records.recordDelivery(f.hr, input),
      ]);
      expect(first).toEqual(replay);
      await records.acknowledgeDelivery(f.member, {
        employeeId: f.employee.id.value,
        deliveryId: first.recordId,
        receivedOn: workDay,
        kind: "employee_self",
        reference: "本人が交付資料を受領確認",
        idempotencyKey: uuid(),
      });
      expect(await records.disclosures(f.member, input)).toHaveLength(2);
      await records.recordInventory(f.hr, {
        employeeId: f.employee.id.value,
        entries: P.RETAINED_RECORD_KINDS.map((kind) => ({
          kind,
          lastEntry: kind === "worker_register" ? null : workDay,
          paymentDue: kind === "attendance" ? "2026-04-25" : null,
          reference: `${kind}/最終対象資料`,
        })),
        idempotencyKey: uuid(),
      });
      const hold = await records.setLegalHold(f.hr, {
        employeeId: f.employee.id.value,
        reason: "照会対象の証拠保全",
        reference: "照会番号1",
        idempotencyKey: uuid(),
      });
      const held = await records.retention(f.hr, input);
      expect(held.activeHolds).toHaveLength(1);
      expect(held.executionAuthorized).toBe(false);
      expect(held.entries.find((r) => r.kind === "attendance")).toMatchObject({
        origin: "2026-04-25",
        erasableOn: "2031-04-26",
      });
      await records.releaseLegalHold(f.hr, {
        employeeId: f.employee.id.value,
        holdId: hold.recordId,
        reason: "照会完了・決裁済み",
        reference: "解除決裁1",
        idempotencyKey: uuid(),
      });
      expect((await records.retention(f.hr, input)).activeHolds).toHaveLength(0);
      expect((await records.retention(f.hr, input)).history).toHaveLength(3);
      await expect(records.disclosures(f.foreign, input)).rejects.toMatchObject({ code: "employee_not_found" });
      await expect(records.retention(f.member, input)).rejects.toMatchObject({ code: "forbidden" });
    }, 30_000);

    it("未来・在籍期間外訂正を申請時にも旧申請の承認時にも拒否し原本を保つ", async () => {
      const f = await fixture();
      const original = await work(f);
      for (const [at, code] of [
        [instant("2026-04-03", 18), "punch_in_future"],
        [instant("2026-04-02", 8), "outside_employment"],
        [instant("2026-03-31", 18), "outside_employment"],
      ] as const) {
        await expect(
          attendance.operations.submit(f.member, {
            employeeId: f.employee.id.value,
            date: workDay,
            type: "punch_correction",
            reason: "勤務日時の訂正申請",
            corrections: [{ target: original[3]!.id, kind: "clock_out", at }],
          }),
        ).rejects.toMatchObject({ code });
        // Legacy or imported pending row must still fail at final approval.
        const storedRequest = A.AttendanceRequest.submit({
          id: A.AttendanceRequestId.of(uuid()),
          tenantId: tenant,
          employeeId: f.employee.id,
          requestedBy: f.member.userId,
          payload: A.RequestPayload.punchCorrection(date(workDay), [
            { target: A.PunchEventId.of(original[3]!.id), kind: A.PunchKind.of("clock_out"), at: P.Timestamp.of(at) },
          ]),
          reason: A.Reason.of("旧申請の日時訂正"),
          requiredSteps: A.ApprovalSteps.of(1),
          now: P.Timestamp.of(seconds),
        });
        const tx = factory.begin();
        tx.requests.add(storedRequest);
        await tx.commit();
        const request = { id: storedRequest.id.value, version: storedRequest.version.value };
        await expect(
          attendance.operations.decide(f.hr, {
            requestId: request.id,
            expectedVersion: request.version,
            decision: "approve",
          }),
        ).rejects.toMatchObject({ code });
        const stored = (await attendance.operations.requests(f.member, f.employee.id.value)).find(
          (r) => r.id === request.id,
        )!;
        expect(stored.version).toBe(request.version);
        expect(stored.decisions).toHaveLength(0);
        await attendance.operations.decide(f.member, {
          requestId: request.id,
          expectedVersion: request.version,
          decision: "withdraw",
        });
      }
      expect(await rawPunches(f)).toHaveLength(4);
      expect((await attendance.monthly(f.member, f.input)).totals.workedSeconds).toBe(28800);
    }, 30_000);

    it("24か月先の締めに影響する過去年休申請を解除前に追加しない", async () => {
      const f = await fixture("2024-04-01");
      await work(f);
      finishPeriod();
      await attendance.operations.close(f.hr, f.input);
      await expect(
        attendance.operations.submit(f.member, {
          employeeId: f.employee.id.value,
          date: "2024-04-01",
          type: "leave",
          unit: "day",
          reason: "過去の年休取得を追加",
        }),
      ).rejects.toMatchObject({ code: "dependent_period_closed" });
      expect(await attendance.operations.requests(f.member, f.employee.id.value)).toHaveLength(0);
      expect((await attendance.operations.closing(f.hr, f.input)).closingSeq).toBe(1);
    }, 30_000);

    it("非年休休業の有給無給差分と取消除外を確定CSVへ保存し旧v1/v2出力を再現する", async () => {
      const f = await fixture();
      const absent = {
        employeeId: f.employee.id.value,
        start: workDay,
        end: workDay,
        kind: "child_nursing",
        paid: false,
        companyDeemsAttendance: false,
        reference: "本人の休暇申出と給与扱いを確認",
        unit: "day" as const,
        secondsPerDay: null,
      };
      const cancelled = await attendance.operations.recordAbsence(f.hr, absent);
      await attendance.operations.cancelAbsence(f.hr, {
        employeeId: f.employee.id.value,
        id: cancelled.id,
        reason: "有給扱いに訂正",
      });
      const paid = await attendance.operations.recordAbsence(f.hr, { ...absent, paid: true });
      finishPeriod();
      await attendance.operations.close(f.hr, f.input);
      const first = await attendance.operations.payroll(f.hr, { ...f.input, closingSeq: 1 });
      expect(first.content).toContain('"kumibase.seconds.v3"');
      expect(first.content).toContain('"年休以外の休業(JSON・給与側で勤務暦照合)"');
      expect(first.content).toContain('""kind"":""child_nursing""');
      expect(first.content).toContain('""paid"":true');
      expect(first.content).toContain(paid.id);
      expect(first.content).not.toContain(cancelled.id);
      const received = await attendance.payrollHandoff.acknowledge(f.hr, {
        ...f.input,
        closingSeq: 1,
        exportHash: first.hash,
        destination: "外部給与",
        externalReference: "休業区分込み受領1",
        receivedAt: seconds,
        idempotencyKey: uuid(),
      });
      const current = await attendance.operations.closing(f.hr, f.input);
      await attendance.operations.reopen(f.hr, {
        ...f.input,
        expectedVersion: current.version!,
        reason: "給与区分を無給へ訂正",
      });
      await attendance.operations.cancelAbsence(f.hr, {
        employeeId: f.employee.id.value,
        id: paid.id,
        reason: "根拠資料を再確認",
      });
      await attendance.operations.recordAbsence(f.hr, absent);
      await attendance.operations.close(f.hr, f.input);
      const next = await attendance.operations.payroll(f.hr, f.input);
      expect(next.content).toContain('""paid"":false');
      expect(next.hash).not.toBe(first.hash);
      const difference = await attendance.payrollHandoff.diff(f.hr, { ...f.input, fromClosingSeq: 1, toClosingSeq: 3 });
      expect(difference.rows[0]).toMatchObject({
        change: "changed",
        beforeAbsencesCaptured: true,
        afterAbsencesCaptured: true,
        beforeAbsences: [{ id: paid.id, paid: true }],
        afterAbsences: [{ paid: false }],
        seconds: { workedSeconds: { delta: 0 }, paidLeaveSeconds: { delta: 0 } },
      });
      expect(difference.requiresPayrollReview).toBe(true);
      expect(received.exportHash).toBe(first.hash);
      expect(await attendance.operations.payroll(f.hr, { ...f.input, closingSeq: 1 })).toEqual(first);
      // Seed a genuine legacy shape: no payrollFormatVersion and no captured absences.
      const legacy = await fixture();
      await work(legacy);
      finishPeriod();
      const report = await attendance.monthly(legacy.member, legacy.input);
      const inputData = JSON.stringify({
        employee: { id: legacy.employee.id.value, code: legacy.employee.code.value, name: legacy.employee.name.value },
      });
      const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(inputData)))]
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      const tx = factory.begin();
      const period = (await tx.closingPeriods.find(tenant, legacy.workplace.id, A.PayrollMonth.of("2026-04")))!;
      period.close({ by: legacy.hr.userId, now: P.Timestamp.of(seconds) });
      tx.closingPeriods.update(period);
      tx.closingPeriods.addSnapshots(tenant, [
        A.ClosingSnapshot.take({
          period,
          employeeId: legacy.employee.id,
          totals: A.AttendanceTotals.of(report.totals),
          report,
          engineVersion: A.EngineVersion.of("legacy-v1"),
          manifest: A.CalculationManifest.of({
            ruleVersion: "legacy-jp",
            inputHash: P.Sha256Hex.of(digest),
            capturedAt: P.Timestamp.of(seconds),
            inputVersions: ["legacy-fixture"],
            inputData,
          }),
        }),
      ]);
      await tx.commit();
      const oldFile = await attendance.operations.payroll(legacy.hr, legacy.input);
      expect(oldFile.content).toContain('"kumibase.seconds.v1"');
      expect(oldFile.content).not.toContain("年休以外の休業");
      expect(await attendance.operations.payroll(legacy.hr, legacy.input)).toEqual(oldFile);
    }, 30_000);

    it("申請の同一キー再送・同時再送は一件になり内容を変えた再送を拒否する", async () => {
      const f = await fixture();
      await work(f, false);
      const input = {
        employeeId: f.employee.id.value,
        date: workDay,
        type: "punch_correction" as const,
        reason: "退勤原記録による訂正",
        corrections: [{ target: null, kind: "clock_out", at: instant(workDay, 18) }],
        idempotencyKey: uuid(),
      };
      const results = await Promise.all([
        attendance.operations.submit(f.member, input),
        attendance.operations.submit(f.member, input),
      ]);
      expect(results[0]).toEqual(results[1]);
      expect(await attendance.operations.submit(f.member, input)).toEqual(results[0]);
      await expect(
        attendance.operations.submit(f.member, { ...input, reason: "異なる申請内容" }),
      ).rejects.toMatchObject({ code: "idempotency_key_reused" });
      expect(await attendance.operations.requests(f.member, f.employee.id.value)).toHaveLength(1);
      expect((await rawPunches(f)).filter((row) => row.source === "correction")).toHaveLength(0);
    }, 30_000);

    it("給与受領の同時再送は一件で保存され、再締めの版差分と旧版の要再照合を保持する", async () => {
      const f = await fixture();
      const punches = await work(f);
      finishPeriod();
      await attendance.operations.close(f.hr, f.input);
      const oldExport = await attendance.operations.payroll(f.hr, { ...f.input, closingSeq: 1 });
      const input = {
        ...f.input,
        closingSeq: 1,
        exportHash: oldExport.hash,
        destination: "給与取込先",
        externalReference: "給与側の受領番号-1",
        receivedAt: seconds,
        idempotencyKey: uuid(),
      };
      const results = await Promise.all([
        attendance.payrollHandoff.acknowledge(f.hr, input),
        attendance.payrollHandoff.acknowledge(f.hr, input),
      ]);
      expect(results[0]).toEqual(results[1]);
      const receipts = async () => {
        const rows = [];
        let after = 0;
        for (;;) {
          const page = await attendance.payrollHandoff.receipts(f.hr, { ...f.input, after, limit: 10 });
          rows.push(...page.rows);
          if (page.nextCursor === null) return rows;
          after = page.nextCursor;
        }
      };
      expect(await receipts()).toMatchObject([{ receiptId: results[0].receiptId, needsReconciliation: false }]);
      await expect(
        attendance.payrollHandoff.acknowledge(f.hr, { ...input, externalReference: "別の受領番号" }),
      ).rejects.toMatchObject({ code: "idempotency_key_reused" });
      await expect(
        attendance.payrollHandoff.acknowledge(f.hr, { ...input, idempotencyKey: uuid(), exportHash: "f".repeat(64) }),
      ).rejects.toMatchObject({ code: "payroll_export_hash_mismatch" });
      const status = await attendance.operations.closing(f.hr, f.input);
      await attendance.operations.reopen(f.hr, {
        ...f.input,
        reason: "給与照合による訂正",
        expectedVersion: status.version!,
      });
      const request = await attendance.operations.submit(f.member, {
        employeeId: f.employee.id.value,
        date: workDay,
        type: "punch_correction",
        reason: "退勤は17時だったため訂正",
        corrections: [{ target: punches[3]!.id, kind: "clock_out", at: instant(workDay, 17) }],
      });
      await attendance.operations.decide(f.hr, {
        requestId: request.id,
        expectedVersion: request.version,
        decision: "approve",
      });
      await attendance.operations.close(f.hr, f.input);
      const diff = await attendance.payrollHandoff.diff(f.hr, { ...f.input, fromClosingSeq: 1, toClosingSeq: 3 });
      expect(diff.rows).toHaveLength(1);
      expect(diff.rows[0]).toMatchObject({
        change: "changed",
        seconds: { workedSeconds: { before: 28800, after: 25200, delta: -3600 } },
      });
      expect(diff.requiresPayrollReview).toBe(true);
      expect(await receipts()).toMatchObject([
        { receiptId: results[0].receiptId, closingSeq: 1, needsReconciliation: true },
      ]);
      expect(await attendance.payrollHandoff.acknowledge(f.hr, input)).toEqual(results[0]);
      expect(await attendance.operations.payroll(f.hr, { ...f.input, closingSeq: 1 })).toEqual(oldExport);
    }, 30_000);

    it("未退勤を訂正申請し、自己承認は拒否・他者承認で8時間になり原本を変更しない", async () => {
      const f = await fixture();
      await work(f, false);
      const before = await rawPunches(f);
      expect((await attendance.monthly(f.member, f.input)).warnings.map((w) => w.code)).toContain("missing_clock_out");
      const request = await requestOut(f, f.selfManager);
      await expect(
        attendance.operations.decide(f.selfManager, {
          requestId: request.id,
          expectedVersion: request.version,
          decision: "approve",
        }),
      ).rejects.toMatchObject({ code: "self_approval" });
      expect(
        (
          await attendance.operations.decide(f.hr, {
            requestId: request.id,
            expectedVersion: request.version,
            decision: "approve",
          })
        ).status,
      ).toBe("approved");
      const report = await attendance.monthly(f.member, f.input);
      expect(report.totals.workedSeconds).toBe(8 * 3600);
      expect(report.warnings).toEqual([]);
      const after = await rawPunches(f);
      expect(after).toHaveLength(4);
      for (const row of before) expect(after.find((candidate) => candidate.id === row.id)).toEqual(row);
      expect(after.filter((row) => row.source === "correction")).toHaveLength(1);
    }, 30_000);

    it("古い承認版・別テナント・他者取下げを拒否し、多段承認は異なる担当者で進める", async () => {
      const f = await fixture();
      await work(f, false);
      const request = await requestOut(f, f.member, 2);
      await expect(
        attendance.operations.decide(f.foreign, {
          requestId: request.id,
          expectedVersion: request.version,
          decision: "approve",
        }),
      ).rejects.toMatchObject({ code: "request_not_found" });
      await expect(
        attendance.operations.decide(f.hr, {
          requestId: request.id,
          expectedVersion: request.version,
          decision: "withdraw",
        }),
      ).rejects.toMatchObject({ code: "not_requester" });
      const firstStep = await attendance.operations.decide(f.hr, {
        requestId: request.id,
        expectedVersion: request.version,
        decision: "approve",
      });
      expect(firstStep.status).toBe("pending");
      expect(firstStep.version).toBe(request.version + 1);
      expect((await rawPunches(f)).filter((row) => row.source === "correction")).toEqual([]);
      await expect(
        attendance.operations.decide(f.hr, {
          requestId: request.id,
          expectedVersion: firstStep.version,
          decision: "approve",
        }),
      ).rejects.toMatchObject({ code: "duplicate_approver" });
      await expect(
        attendance.operations.decide(f.hr, {
          requestId: request.id,
          expectedVersion: request.version,
          decision: "approve",
        }),
      ).rejects.toMatchObject({ code: "stale_version" });
      expect(
        (
          await attendance.operations.decide(f.approvers[1]!, {
            requestId: request.id,
            expectedVersion: firstStep.version,
            decision: "approve",
          })
        ).status,
      ).toBe("approved");
      await expect(attendance.operations.requests(f.foreign, f.employee.id.value)).rejects.toMatchObject({
        code: "employee_not_found",
      });
    }, 30_000);

    it("同じ版への競合承認は1件だけ確定し、訂正打刻も一度だけ作る", async () => {
      const f = await fixture();
      await work(f, false);
      const request = await requestOut(f);
      const decisions = await Promise.allSettled([
        attendance.operations.decide(f.hr, {
          requestId: request.id,
          expectedVersion: request.version,
          decision: "approve",
        }),
        attendance.operations.decide(f.approvers[1]!, {
          requestId: request.id,
          expectedVersion: request.version,
          decision: "approve",
        }),
      ]);
      expect(decisions.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(decisions.filter((r) => r.status === "rejected")).toHaveLength(1);
      expect((await rawPunches(f)).filter((row) => row.source === "correction")).toHaveLength(1);
      expect((await attendance.operations.requests(f.member, f.employee.id.value))[0]!.decisions).toHaveLength(1);
    }, 30_000);

    it("締めsnapshotと同版給与CSVは改姓後も一致し、解除・訂正・再締めで旧版を保持する", async () => {
      const f = await fixture();
      const punches = await work(f);
      finishPeriod();
      const closed = await attendance.operations.close(f.hr, f.input);
      expect(closed.closingSeq).toBe(1);
      const first = await attendance.operations.payroll(f.hr, f.input);
      expect(first.unit).toBe("seconds");
      expect(first.content).toContain('"28800"');
      const frozen = await attendance.monthly(f.member, f.input);
      expect(frozen.isClosed).toBe(true);
      expect(frozen.totals.workedSeconds).toBe(28800);
      const tx = factory.begin(),
        employee = (await tx.employees.findById(tenant, f.employee.id))!;
      employee.rename(P.PersonName.of("変更後の氏名"), null, P.Timestamp.of(seconds));
      tx.employees.update(employee);
      await tx.commit();
      expect(await attendance.operations.payroll(f.hr, f.input)).toEqual(first);
      await expect(requestOut(f)).rejects.toMatchObject({ code: "period_closed" });
      const status = await attendance.operations.closing(f.hr, f.input);
      await attendance.operations.reopen(f.hr, {
        ...f.input,
        reason: "退勤を実記録と照合",
        expectedVersion: status.version!,
      });
      const request = await attendance.operations.submit(f.member, {
        employeeId: f.employee.id.value,
        date: workDay,
        type: "punch_correction",
        reason: "実際の退勤は17時",
        corrections: [{ target: punches[3]!.id, kind: "clock_out", at: instant(workDay, 17) }],
      });
      await attendance.operations.decide(f.hr, {
        requestId: request.id,
        expectedVersion: request.version,
        decision: "approve",
      });
      expect((await attendance.operations.close(f.hr, f.input)).closingSeq).toBe(3);
      const latest = await attendance.operations.payroll(f.hr, f.input);
      expect(latest.content).toContain("変更後の氏名");
      expect(latest.content).toContain('"25200"');
      expect(await attendance.operations.payroll(f.hr, { ...f.input, closingSeq: 1 })).toEqual(first);
      expect(Number((await rawPunches(f)).find((row) => row.id === punches[3]!.id)!.occurred_at)).toBe(
        instant(workDay, 18),
      );
    }, 30_000);

    it("承認待ちがある期間を締めず、失敗した締めイベントやsnapshotを保存しない", async () => {
      const f = await fixture();
      await work(f);
      await attendance.operations.submit(f.member, {
        employeeId: f.employee.id.value,
        date: workDay,
        type: "punch_correction",
        reason: "時刻を確認中",
        corrections: [{ target: null, kind: "clock_out", at: instant(workDay, 18) }],
      });
      finishPeriod();
      await expect(attendance.operations.close(f.hr, f.input)).rejects.toMatchObject({
        code: "pending_requests_in_period",
      });
      expect((await attendance.operations.closing(f.hr, f.input)).events).toEqual([]);
      await expect(attendance.operations.payroll(f.hr, f.input)).rejects.toMatchObject({ code: "period_not_closed" });
    }, 30_000);

    it("打刻も休暇もない所定日をmissing_work_recordとして検出して締めを拒否", async () => {
      const f = await fixture();
      finishPeriod();
      const report = await attendance.monthly(f.member, f.input);
      expect(report.warnings).toContainEqual({ code: "missing_work_record", date: workDay });
      await expect(attendance.operations.close(f.hr, f.input)).rejects.toMatchObject({
        code: "attendance_requires_review",
      });
    }, 30_000);

    it("無給育児休業は年休残高を消化せず、年休と別に記録・取消する", async () => {
      const f = await fixture("2025-10-01");
      const tx = factory.begin();
      tx.leaveGrants.add(
        A.LeaveGrant.grant({
          id: A.LeaveGrantId.of(uuid()),
          tenantId: tenant,
          employeeId: f.employee.id,
          date: date(workDay),
          days: A.LeaveDays.of(10),
          expiresOn: date("2028-04-01"),
          source: A.LeaveGrantSource.of("statutory"),
          attendance: A.AttendanceRatio.of(100, 100),
          createdAt: P.Timestamp.of(seconds),
        }),
      );
      await tx.commit();
      const before = await attendance.operations.leave(f.member, { employeeId: f.employee.id.value, asOf: workDay });
      const absence = await attendance.operations.recordAbsence(f.hr, {
        employeeId: f.employee.id.value,
        start: workDay,
        end: workDay,
        kind: "childcare",
        paid: false,
        companyDeemsAttendance: false,
        reference: "本人申出と対象要件を確認した法定育休",
        unit: "day",
        secondsPerDay: null,
      });
      const after = await attendance.operations.leave(f.member, { employeeId: f.employee.id.value, asOf: workDay });
      expect(after.balance).toEqual(before.balance);
      expect(after.usages).toEqual([]);
      expect(absence.attendanceTreatment).toBe("deemed");
      expect(absence.paid).toBe(false);
      finishPeriod();
      expect((await attendance.monthly(f.member, f.input)).warnings).toEqual([]);
      await attendance.operations.cancelAbsence(f.hr, {
        employeeId: f.employee.id.value,
        id: absence.id,
        reason: "取得日変更のため取消",
      });
      expect((await attendance.operations.absences(f.member, f.employee.id.value))[0]!.cancelledAt).not.toBeNull();
      expect((await attendance.monthly(f.member, f.input)).warnings.map((w) => w.code)).toContain(
        "missing_work_record",
      );
    }, 30_000);

    it("従業員と他テナント管理者は締め・出力・労務更新の権限境界を越えられない", async () => {
      const f = await fixture();
      await work(f);
      finishPeriod();
      await expect(attendance.operations.close(f.member, f.input)).rejects.toBeInstanceOf(P.ForbiddenError);
      await expect(attendance.operations.payroll(f.member, f.input)).rejects.toBeInstanceOf(P.ForbiddenError);
      await expect(attendance.operations.close(f.foreign, f.input)).rejects.toMatchObject({
        code: "workplace_not_found",
      });
      await expect(attendance.operations.absences(f.foreign, f.employee.id.value)).rejects.toMatchObject({
        code: "employee_not_found",
      });
      const tx = factory.begin(),
        personnel = P.PersonnelRecord.create({
          employeeId: f.employee.id,
          tenantId: tenant,
          now: P.Timestamp.of(seconds),
        });
      personnel.update(
        {
          birthDate: date("1990-01-01"),
          gender: P.Gender.of("female"),
          address: P.PostalAddress.of("検証用所在地"),
          retireReason: P.RetireReason.of("死亡退職"),
          statutoryDetails: P.StatutoryPersonnelDetails.of({
            careerHistory: "本人資料と照合した検証用履歴",
            workDescription: "ソフトウェアの設計と検証",
            deathDate: workDay,
            deathCause: "確認済みの検証用死亡原因",
          }),
        },
        P.Timestamp.of(seconds),
      );
      tx.personnelRecords.add(personnel);
      await tx.commit();
      await expect(
        attendance.operations.workerRegister(f.member, { employeeId: f.employee.id.value, asOf: workDay }),
      ).rejects.toBeInstanceOf(P.ForbiddenError);
      const register = await attendance.operations.workerRegister(f.hr, {
        employeeId: f.employee.id.value,
        asOf: workDay,
      });
      expect(register.content).toContain("本人資料と照合した検証用履歴");
      expect(register.content).toContain("ソフトウェアの設計と検証");
      expect(register.content).toContain("確認済みの検証用死亡原因");
      expect((await attendance.operations.closing(f.hr, f.input)).isClosed).toBe(false);
    }, 30_000);
    it("競合した締めは1件だけ確定し、同じ従業員のsnapshotを重複させない", async () => {
      const f = await fixture();
      await work(f);
      finishPeriod();
      const results = await Promise.allSettled([
        attendance.operations.close(f.hr, f.input),
        attendance.operations.close(f.approvers[1]!, f.input),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
      const period = (await factory.begin().closingPeriods.find(tenant, f.workplace.id, A.PayrollMonth.of("2026-04")))!;
      expect(period.events.map((e) => e.kind.value)).toEqual(["close"]);
      expect(await factory.begin().closingPeriods.listSnapshots(tenant, period.id, 1)).toHaveLength(1);
    }, 30_000);
    it("残年休1日の異なる2申請を同時承認しても一件だけ消化し残高を負にしない", async () => {
      const f = await fixture("2025-04-01", "2026-04-02");
      seconds = instant("2026-04-02", 9);
      const tx = factory.begin();
      tx.leaveGrants.add(
        A.LeaveGrant.grant({
          id: A.LeaveGrantId.of(uuid()),
          tenantId: tenant,
          employeeId: f.employee.id,
          date: date("2025-10-01"),
          days: A.LeaveDays.of(10),
          expiresOn: date("2027-10-01"),
          source: A.LeaveGrantSource.of("manual"),
          attendance: null,
          createdAt: P.Timestamp.of(seconds),
        }),
      );
      for (const day of [
        "2025-10-02",
        "2025-10-03",
        "2025-10-06",
        "2025-10-07",
        "2025-10-08",
        "2025-10-09",
        "2025-10-10",
        "2025-10-14",
        "2025-10-15",
      ]) {
        const request = A.AttendanceRequest.submit({
          id: A.AttendanceRequestId.of(uuid()),
          tenantId: tenant,
          employeeId: f.employee.id,
          requestedBy: f.member.userId,
          payload: A.RequestPayload.leave(date(day), A.LeaveUnit.of("day"), null),
          reason: A.Reason.of("過去の本人年休申請原本"),
          requiredSteps: A.ApprovalSteps.of(1),
          now: P.Timestamp.of(seconds),
        });
        request.approve({ by: f.hr.userId, comment: null, now: P.Timestamp.of(seconds) });
        tx.requests.add(request);
        tx.leaveUsages.add(
          A.LeaveUsage.take({
            id: A.LeaveUsageId.of(uuid()),
            tenantId: tenant,
            employeeId: f.employee.id,
            date: date(day),
            unit: A.LeaveUnit.of("day"),
            hours: null,
            origin: A.LeaveOrigin.of("request"),
            requestId: request.id,
            createdAt: P.Timestamp.of(seconds),
          }),
        );
      }
      await tx.commit();
      const requests: Awaited<ReturnType<typeof attendance.operations.submit>>[] = [];
      for (const day of [workDay, "2026-04-02"])
        requests.push(
          await attendance.operations.submit(f.member, {
            employeeId: f.employee.id.value,
            date: day,
            type: "leave",
            unit: "day",
            reason: "別日での年休取得申請",
          }),
        );
      const decisions = await Promise.allSettled(
        requests.map((request) =>
          attendance.operations.decide(f.hr, {
            requestId: request.id,
            expectedVersion: request.version,
            decision: "approve",
          }),
        ),
      );
      expect(decisions.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(decisions.filter((r) => r.status === "rejected")).toHaveLength(1);
      const balance = await attendance.operations.leave(f.member, {
        employeeId: f.employee.id.value,
        asOf: "2026-04-02",
      });
      const rejected = decisions.find((r) => r.status === "rejected")!;
      const failure: unknown = rejected.reason;
      expect(failure).toMatchObject({ code: expect.stringMatching(/^(conflict|insufficient_balance)$/) });
      expect(balance.balance).toEqual({ days: 0, hours: 0 });
      expect(balance.usages).toHaveLength(10);
      expect(balance.errors).toEqual([]);
      const stored = (await attendance.operations.requests(f.member, f.employee.id.value)).filter((row) =>
        requests.some((request) => request.id === row.id),
      );
      expect(stored.filter((r) => r.status === "approved")).toHaveLength(1);
      expect(stored.filter((r) => r.status === "pending")).toHaveLength(1);
      expect(stored.find((r) => r.status === "pending")!.decisions).toHaveLength(0);
    }, 30_000);

    it("年休の法定初回10日付与から本人申請・他者承認で1日だけ消化して締められる", async () => {
      const f = await fixture("2025-10-01");
      await attendance.operations.grant(f.hr, {
        employeeId: f.employee.id.value,
        date: workDay,
        days: 10,
        reason: "6か月継続・全労働日出勤を資料で確認",
        attended: 100,
        workdays: 100,
      });
      const request = await attendance.operations.submit(f.member, {
        employeeId: f.employee.id.value,
        date: workDay,
        type: "leave",
        reason: "年次有給休暇の取得",
        unit: "day",
      });
      await attendance.operations.decide(f.hr, {
        requestId: request.id,
        expectedVersion: request.version,
        decision: "approve",
      });
      const balance = await attendance.operations.leave(f.member, { employeeId: f.employee.id.value, asOf: workDay });
      expect(balance.usages).toHaveLength(1);
      expect(balance.errors).toEqual([]);
      expect(balance.balance).toEqual({ days: 9, hours: 0 });
      finishPeriod();
      const report = await attendance.monthly(f.member, f.input);
      expect(report.totals.workedSeconds).toBe(0);
      expect(report.totals.paidLeaveSeconds).toBe(28800);
      expect(report.warnings).toEqual([]);
      expect((await attendance.operations.close(f.hr, f.input)).isClosed).toBe(true);
      const usage = balance.usages[0]!;
      await expect(
        attendance.operations.cancelLeave(f.hr, { usageId: usage.id, reason: "取得日を変更" }),
      ).rejects.toMatchObject({ code: "period_closed" });
      const closed = await attendance.operations.closing(f.hr, f.input);
      await attendance.operations.reopen(f.hr, {
        ...f.input,
        expectedVersion: closed.version!,
        reason: "年休の取消を確認",
      });
      await attendance.operations.cancelLeave(f.hr, { usageId: usage.id, reason: "実取得日の訂正" });
      const restored = await attendance.operations.leave(f.member, { employeeId: f.employee.id.value, asOf: workDay });
      expect(restored.balance).toEqual({ days: 10, hours: 0 });
      expect(restored.usages[0]!.cancelledAt).not.toBeNull();
    }, 30_000);
    it("取れなかった休憩は架空控除せず、他者の理由付き確認で実労働8時間と警告を確定出力する", async () => {
      const f = await fixture();
      await punch(f, "clock_in", 9);
      await punch(f, "clock_out", 17);
      finishPeriod();
      const report = await attendance.monthly(f.member, f.input);
      expect(report.totals.workedSeconds).toBe(28800);
      expect(report.warnings.map((w) => w.code)).toEqual(["insufficient_break"]);
      await expect(attendance.operations.close(f.hr, f.input)).rejects.toMatchObject({
        code: "attendance_requires_review",
      });
      const reviewedViolationReason =
        "本人と客観記録を照合。休憩を取れず8時間連続勤務したため、実働を減らさず記録し再発防止を別途実施する。";
      await expect(
        attendance.operations.close(f.selfManager, { ...f.input, reviewedViolationReason }),
      ).rejects.toMatchObject({ code: "self_exception_review" });
      expect((await attendance.operations.close(f.hr, { ...f.input, reviewedViolationReason })).isClosed).toBe(true);
      const frozen = await attendance.monthly(f.member, f.input);
      expect(frozen.isClosed).toBe(true);
      expect(frozen.totals.workedSeconds).toBe(28800);
      expect(frozen.warnings.map((w) => w.code)).toEqual(["insufficient_break"]);
      expect((await rawPunches(f)).map((row) => row.kind)).toEqual(["clock_in", "clock_out"]);
      const period = (await factory.begin().closingPeriods.find(tenant, f.workplace.id, A.PayrollMonth.of("2026-04")))!;
      const snapshots = await factory.begin().closingPeriods.listSnapshots(tenant, period.id, 1);
      expect(snapshots).toHaveLength(1);
      expect(snapshots[0]!.engineVersion.value).toBe("kumibase-0.0.1+att.20261207");
      expect(snapshots[0]!.manifest!.data.ruleVersion).toBe("jp-2026-12-07-attendance.1");
      expect(JSON.parse(snapshots[0]!.manifest!.data.inputData!)).toMatchObject({
        closingReview: { note: reviewedViolationReason, issues: ["insufficient_break"] },
      });
      const output = await attendance.operations.payroll(f.hr, f.input);
      expect(output.content).toContain('"確認事項"');
      expect(output.content).toContain('"insufficient_break"');
      expect(output.content).toContain('"28800"');
    }, 30_000);
    it("未退勤・勤務記録不足は例外確認理由があっても締めを確定しない", async () => {
      const f = await fixture();
      await work(f, false);
      finishPeriod();
      const report = await attendance.monthly(f.member, f.input);
      expect(report.warnings.map((w) => w.code)).toContain("missing_clock_out");
      await expect(
        attendance.operations.close(f.hr, { ...f.input, reviewedViolationReason: "担当者が内容を確認した" }),
      ).rejects.toMatchObject({ code: "attendance_requires_review" });
      expect((await attendance.operations.closing(f.hr, f.input)).isClosed).toBe(false);
      const empty = await fixture();
      finishPeriod();
      await expect(
        attendance.operations.close(empty.hr, { ...empty.input, reviewedViolationReason: "担当者が内容を確認した" }),
      ).rejects.toMatchObject({ code: "attendance_requires_review" });
    }, 30_000);
  });
}
