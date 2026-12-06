import { createAttendance, type DefinitionInput } from "@kumibase/attendance-application";
import * as A from "@kumibase/attendance-domain";
import { atLocalTime, localDateOf } from "@kumibase/datetime";
import { createJpRules, isNationalHoliday } from "@kumibase/jp";
import { createOrganization, type Actor } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { BusinessHarness } from "./business-testing.ts";
import { createPersonnelCipher } from "./personnel-cipher.ts";
import { createSqlUnitOfWorkFactory } from "./unit-of-work.ts";

const uuid = () => crypto.randomUUID();
const instant = (date: string, hour: number, seconds = 0) => atLocalTime(date, hour * 3600 + seconds, 9 * 3600);
const fixed: DefinitionInput = {
  kind: "fixed",
  schedule: { start: 32400, end: 64800, breakSeconds: 3600 },
  flex: null,
};

export function defineAttendanceApplicationContract(
  name: string,
  makeHarness: () => Promise<BusinessHarness>,
  timeout = 5000,
): void {
  describe(`勤怠ユースケース(${name})`, { timeout }, () => {
    let h: BusinessHarness;
    let factory: ReturnType<typeof createSqlUnitOfWorkFactory>;
    let organization: ReturnType<typeof createOrganization>;
    let attendance: ReturnType<typeof createAttendance>;
    let admin: Actor;
    let seconds = instant("2026-04-01", 9);
    const tenant = P.TenantId.of(uuid()),
      clock = { now: () => seconds },
      ids = { next: uuid },
      time = { dateAt: (at: number) => localDateOf(at, 32400), offsetAt: () => 32400 };
    const actor = (roles: string[], employeeId: P.EmployeeId | null): Actor => ({
      userId: P.UserId.of(uuid()),
      email: P.EmailAddress.of("actor@example.com"),
      membership: P.Membership.create({
        id: P.MembershipId.of(uuid()),
        tenantId: tenant,
        userId: P.UserId.of(uuid()),
        kind: P.MembershipKind.of(employeeId ? "employee" : "external"),
        employeeId,
        roles: P.RoleSet.of(roles),
        createdAt: P.Timestamp.of(seconds),
      }),
    });
    beforeAll(async () => {
      h = await makeHarness();
      factory = createSqlUnitOfWorkFactory(h.executor, {
        personnelCipher: await createPersonnelCipher(new Uint8Array(32).fill(3)),
      });
      const tx = factory.begin();
      tx.tenants.addFirst(
        P.Tenant.create({
          id: tenant,
          name: P.TenantName.of("勤怠会社"),
          size: P.EnterpriseSize.sme(),
          createdAt: P.Timestamp.of(seconds),
        }),
      );
      tx.audit.startChain(tenant);
      await tx.commit();
      admin = actor(["admin"], null);
      organization = createOrganization({ uow: factory, clock, ids, time, personnelEnabled: true });
      attendance = createAttendance({
        uow: factory,
        clock,
        ids,
        time,
        rules: (p) => createJpRules(p).workingTime,
        holidays: { isHoliday: (date) => isNationalHoliday(date.value) },
        capabilities: { workSystems: ["fixed", "flex", "monthly_variable"] },
      });
    }, 60_000);
    afterAll(async () => h?.close());
    const fixture = async (definition = fixed, hire = "2026-04-01", includeNationalHolidays = false) => {
      if (definition.flex) definition = { ...definition, flex: { ...definition.flex, standardDaySeconds: 28800 } };
      seconds = instant("2026-04-01", 9);
      const e = P.Employee.register({
          id: P.EmployeeId.of(uuid()),
          tenantId: tenant,
          code: P.EmployeeCode.of(uuid().slice(0, 8)),
          name: P.PersonName.of("従業員"),
          nameKana: null,
          hireDate: P.CalendarDate.of(hire),
          now: P.Timestamp.of(seconds),
        }),
        tx = factory.begin();
      tx.employees.add(e);
      await tx.commit();
      const w = await organization.createWorkplace(admin, {
          name: "本社",
          specialMeasure: false,
          timeZone: "Asia/Tokyo",
        }),
        s = await attendance.settings.createSystem(admin, { name: "勤務", effectiveFrom: "2026-04-01", definition });
      await organization.setEmployment(admin, e.id.value, {
        effectiveFrom: hire,
        workplaceId: w.id,
        departmentId: null,
        jobTitle: null,
        employmentType: "regular",
        expectedVersion: null,
      });
      await attendance.settings.setRule(admin, w.id, {
        effectiveFrom: "2026-04-01",
        weekStart: 1,
        closingDay: 0,
        autoDeductBreak: false,
        legalHoliday: { kind: "weekday", day: 0 },
        expectedVersion: null,
      });
      await attendance.settings.setCalendar(admin, w.id, {
        effectiveFrom: "2026-04-01",
        weekdays: [0, 6],
        includeNationalHolidays,
        expectedVersion: null,
      });
      await attendance.settings.setAssignment(admin, e.id.value, {
        effectiveFrom: hire,
        workSystemId: s.id,
        leaveGrantClass: "full",
        leaveGrantMethod: "hire_date",
        weeklyWorkdays: 5,
        expectedVersion: null,
      });
      return { e, w, s, member: actor(["member"], e.id) };
    };
    const punch = (member: Actor, kind: string, key: string = uuid(), occurredAt: number | null = null) =>
      attendance.punch(
        member,
        key,
        { kind, occurredAt, source: "web", location: null },
        { ip: "127.0.0.1", userAgent: "Test" },
      );
    const report = (f: Awaited<ReturnType<typeof fixture>>, month = "2026-04") =>
      attendance.monthly(f.member, { employeeId: f.e.id.value, workplaceId: f.w.id, month });
    it("設定 → 打刻 → 月次・日次まで接続し、秒を丸めず集計する", async () => {
      const f = await fixture();
      seconds = instant("2026-04-01", 9, 1);
      await punch(f.member, "clock_in");
      seconds = instant("2026-04-01", 12);
      await punch(f.member, "break_start");
      seconds = instant("2026-04-01", 13);
      await punch(f.member, "break_end");
      seconds = instant("2026-04-01", 18, 2);
      await punch(f.member, "clock_out");
      const r = await report(f);
      expect(r.totals.workedSeconds).toBe(28801);
      expect(r.totals.overtimeSeconds).toBe(1);
      expect(r.days).toHaveLength(30);
      // 所定時間帯との重なりは09:00:01–12:00と13:00–18:00の計28,799秒。
      // 時間数による所定内分類28,800秒との差1秒を、確認が必要な警告として返す。
      expect(r.warnings).toEqual([
        {
          code: "schedule_classification_requires_review",
          date: "2026-04-01",
          detail: { scheduledWindowWorkedSeconds: 28799, withinScheduledSeconds: 28800 },
        },
      ]);
      const daily = await attendance.daily(f.member, {
        employeeId: f.e.id.value,
        workplaceId: f.w.id,
        date: "2026-04-01",
      });
      expect(daily.day.workedSeconds).toBe(28801);
      expect(
        await attendance.punches(f.member, {
          employeeId: f.e.id.value,
          from: instant("2026-04-01", 0),
          to: instant("2026-04-02", 0),
        }),
      ).toHaveLength(4);
    });
    it("同じキーの同時送信も1件だけ保存し、後日の再送でも元の時刻と ID を返す", async () => {
      const f = await fixture(),
        key: string = uuid(),
        before = await factory.begin().audit.countUnsealed(tenant);
      const results = await Promise.all([
        punch(f.member, "clock_in", key),
        punch(f.member, "clock_in", key),
        punch(f.member, "clock_in", key),
      ]);
      expect(new Set(results.map((r) => r.id)).size).toBe(1);
      expect(await factory.begin().audit.countUnsealed(tenant)).toBe(before + 1);
      seconds = instant("2026-05-01", 9);
      expect(await punch(f.member, "clock_in", key)).toEqual(results[0]);
      await expect(punch(f.member, "clock_out", key)).rejects.toThrow(/idempotency_key_reused/);
      expect(await factory.begin().idempotency.find(P.TenantId.of(uuid()), f.member.userId, key)).toBeNull();
    });
    it("異なるキーで同時に打刻しても、月度の作成競合を読み直して保存する", async () => {
      const f = await fixture();
      const out = await Promise.all([punch(f.member, "clock_in"), punch(f.member, "break_start")]);
      expect(new Set(out.map((r) => r.id)).size).toBe(2);
    });
    it("未退勤の勤務は推測で埋めず、本人以外の閲覧・設定・打刻を拒否する", async () => {
      const f = await fixture();
      await punch(f.member, "clock_in");
      expect((await report(f)).totals.workedSeconds).toBe(0);
      expect((await report(f)).warnings.map((w) => w.code)).toContain("missing_clock_out");
      const other = actor(["member"], P.EmployeeId.of(uuid()));
      await expect(
        attendance.monthly(other, { employeeId: f.e.id.value, workplaceId: f.w.id, month: "2026-04" }),
      ).rejects.toThrow(/permission .* required/);
      await expect(attendance.settings.listSystems(f.member)).rejects.toThrow(/permission .* required/);
      await expect(punch(admin, "clock_in")).rejects.toThrow(/employee_link_required/);
      await expect(punch(actor(["advisor"], f.e.id), "clock_in")).resolves.toMatchObject({ employeeId: f.e.id.value });
      await expect(organization.getPersonnel(actor(["advisor"], null), f.e.id.value)).rejects.toThrow(
        /permission .* required/,
      );
    });
    it("HR・管理者でも自分自身の雇用条件・勤怠の割り当てを変えられない", async () => {
      const f = await fixture(),
        self = actor(["admin", "member"], f.e.id);
      await expect(
        organization.setEmployment(self, f.e.id.value, {
          effectiveFrom: "2026-05-01",
          workplaceId: f.w.id,
          departmentId: null,
          jobTitle: null,
          employmentType: "regular",
          expectedVersion: 1,
        }),
      ).rejects.toThrow(/self_employment_change/);
      await expect(
        attendance.settings.setAssignment(self, f.e.id.value, {
          effectiveFrom: "2026-05-01",
          workSystemId: f.s.id,
          leaveGrantClass: "full",
          leaveGrantMethod: "hire_date",
          weeklyWorkdays: 5,
          expectedVersion: 1,
        }),
      ).rejects.toThrow(/self_employment_change/);
      await expect(punch(self, "clock_in")).resolves.toMatchObject({ employeeId: f.e.id.value });
    });
    it("過去の打刻の直接追加・未来の打刻・修正経路の偽装と不正なキーを拒否する", async () => {
      const f = await fixture();
      await expect(punch(f.member, "clock_in", uuid(), seconds - 301)).rejects.toThrow(
        /punch_requires_correction_request/,
      );
      await expect(punch(f.member, "clock_in", uuid(), seconds + 301)).rejects.toThrow(
        /punch_requires_correction_request/,
      );
      await expect(
        attendance.punch(
          f.member,
          uuid(),
          { kind: "clock_in", source: "correction", occurredAt: null, location: null },
          { ip: null, userAgent: null },
        ),
      ).rejects.toThrow(/correction_requires_request/);
      await expect(punch(f.member, "clock_in", "")).rejects.toThrow(/invalid_idempotency_key/);
      await expect(punch(f.member, "clock_in", "x".repeat(129))).rejects.toThrow(/invalid_idempotency_key/);
      expect(
        await factory
          .begin()
          .punches.listByEmployee(tenant, f.e.id, P.Timestamp.of(seconds - 1000), P.Timestamp.of(seconds + 1000)),
      ).toEqual([]);
    });
    it("日またぎの退勤は、出勤日の月度が締められていれば新しい月度も打刻も保存しない", async () => {
      const f = await fixture();
      seconds = instant("2026-04-30", 23);
      const first = await punch(f.member, "clock_in", "overnight");
      const tx = factory.begin(),
        p = (await tx.closingPeriods.find(tenant, P.WorkplaceId.of(f.w.id), A.PayrollMonth.of("2026-04")))!;
      p.close({ by: admin.userId, now: P.Timestamp.of(seconds) });
      tx.closingPeriods.update(p);
      await tx.commit();
      seconds = instant("2026-05-01", 1);
      await expect(punch(f.member, "clock_out", "overnight-out")).rejects.toThrow(/period_closed/);
      expect(await punch(f.member, "clock_in", "overnight")).toEqual(first);
      expect(
        await factory.begin().closingPeriods.find(tenant, P.WorkplaceId.of(f.w.id), A.PayrollMonth.of("2026-05")),
      ).toBeNull();
      expect(await factory.begin().idempotency.find(tenant, f.member.userId, "overnight-out")).toBeNull();
    });
    it("週の40時間超は、日次APIでも月次APIと同じ結果になる", async () => {
      const f = await fixture();
      for (const date of ["2026-04-06", "2026-04-07", "2026-04-08", "2026-04-09", "2026-04-10", "2026-04-11"]) {
        seconds = instant(date, 9);
        await punch(f.member, "clock_in");
        seconds = instant(date, 12);
        await punch(f.member, "break_start");
        seconds = instant(date, 13);
        await punch(f.member, "break_end");
        seconds = instant(date, 19);
        await punch(f.member, "clock_out");
      }
      const daily = await attendance.daily(f.member, {
        employeeId: f.e.id.value,
        workplaceId: f.w.id,
        date: "2026-04-11",
      });
      expect(daily.day.overtimeSeconds).toBe(9 * 3600);
      expect((await report(f)).totals.overtimeSeconds).toBe(14 * 3600);
    }, 30_000);
    it("休憩自動控除・資格なし休日変更・所定と不一致の比例付与を設定時に拒否する", async () => {
      const f = await fixture();
      const settings = await attendance.settings.getWorkplace(admin, f.w.id);
      const rule = {
        effectiveFrom: "2026-05-01",
        weekStart: 1,
        closingDay: 0,
        autoDeductBreak: false,
        legalHoliday: { kind: "weekday", day: 0 },
        expectedVersion: settings.workRule!.version,
      };
      await expect(attendance.settings.setRule(admin, f.w.id, { ...rule, autoDeductBreak: true })).rejects.toThrow(
        /automatic_break/,
      );
      await expect(
        attendance.settings.setRule(admin, f.w.id, { ...rule, legalHoliday: { kind: "calendar", day: null } }),
      ).rejects.toThrow(/calendar_legal_holiday/);
      await expect(
        attendance.settings.setOverride(admin, f.w.id, { date: "2026-04-05", kind: "workday" }),
      ).rejects.toThrow(/legal_holiday_transfer/);
      const assignment = await attendance.settings.getAssignment(admin, f.e.id.value);
      await expect(
        attendance.settings.setAssignment(admin, f.e.id.value, {
          effectiveFrom: "2026-05-01",
          workSystemId: f.s.id,
          leaveGrantClass: "days4",
          leaveGrantMethod: "hire_date",
          weeklyWorkdays: 4,
          expectedVersion: assignment!.version,
        }),
      ).rejects.toThrow(/weekly_workdays_schedule_mismatch/);
    });
    it("[AT-027] 前倒し付与の重複義務期間が未検証の間は一斉基準日設定を拒否し入社日基準の履歴を保つ", async () => {
      const f = await fixture();
      const before = await attendance.settings.getAssignment(admin, f.e.id.value);
      await expect(
        attendance.settings.setAssignment(admin, f.e.id.value, {
          effectiveFrom: "2026-05-01",
          workSystemId: f.s.id,
          leaveGrantClass: "full",
          leaveGrantMethod: "fixed_date:04-01",
          weeklyWorkdays: 5,
          expectedVersion: before!.version,
        }),
      ).rejects.toMatchObject({ code: "advanced_leave_grant_support_pending" });
      expect(await attendance.settings.getAssignment(admin, f.e.id.value)).toEqual(before);
      expect(before!.entries.every((entry) => entry.leaveGrantMethod === "hire_date")).toBe(true);
    });
    it("[POL-005] 未来カレンダーを同日差替え・取消し、取り消した原本より前の日付へ新しい予約を設定できる", async () => {
      const f = await fixture();
      const original = (await attendance.settings.getWorkplace(admin, f.w.id)).holidayCalendar!;
      const set = (version: number, weekdays: number[], correctionReason?: string) =>
        attendance.settings.setCalendar(admin, f.w.id, {
          effectiveFrom: "2026-06-01",
          weekdays,
          includeNationalHolidays: false,
          expectedVersion: version,
          ...(correctionReason === undefined ? {} : { correctionReason }),
        });
      const planned = (await set(original.version, [0, 6])).holidayCalendar!;
      const replaced = (await set(planned.version, [0], "曜日の入力誤りを開始前に訂正")).holidayCalendar!;
      expect(replaced.entries.map((entry) => entry.weekdays)).toEqual([[0, 6], [0]]);
      await expect(set(planned.version, [6], "古い版")).rejects.toMatchObject({ code: "stale_version" });
      await attendance.settings.cancelFuture(admin, {
        kind: "holiday_calendar",
        id: f.w.id,
        effectiveFrom: "2026-06-01",
        expectedVersion: replaced.version,
        reason: "変更を見送り",
      });
      const cancelled = (await attendance.settings.getWorkplace(admin, f.w.id)).holidayCalendar!;
      expect(cancelled.entries).toEqual(original.entries);
      const next = await attendance.settings.setCalendar(admin, f.w.id, {
        effectiveFrom: "2026-05-01",
        weekdays: [0],
        includeNationalHolidays: true,
        expectedVersion: cancelled.version,
      });
      expect(next.holidayCalendar!.entries.map((entry) => entry.effectiveFrom)).toEqual(["2026-04-01", "2026-05-01"]);
      await expect(
        attendance.settings.cancelFuture(admin, {
          kind: "holiday_calendar",
          id: f.w.id,
          effectiveFrom: "2026-05-01",
          expectedVersion: next.holidayCalendar!.version,
          reason: "",
        }),
      ).rejects.toThrow(/reason/);
    });
    it("[POL-005] 未来就業規則の差替え・取消でも週と締めの起算変更を解放しない", async () => {
      const f = await fixture(),
        before = (await attendance.settings.getWorkplace(admin, f.w.id)).workRule!;
      const input = {
        effectiveFrom: "2026-06-01",
        weekStart: 1,
        closingDay: 0,
        autoDeductBreak: false,
        legalHoliday: { kind: "weekday", day: 0 },
      };
      const planned = (await attendance.settings.setRule(admin, f.w.id, { ...input, expectedVersion: before.version }))
        .workRule!;
      await expect(
        attendance.settings.setRule(admin, f.w.id, {
          ...input,
          weekStart: 0,
          expectedVersion: planned.version,
          correctionReason: "起算変更は別移行",
        }),
      ).rejects.toMatchObject({ code: "work_rule_boundary_change_not_supported" });
      const replaced = (
        await attendance.settings.setRule(admin, f.w.id, {
          ...input,
          expectedVersion: planned.version,
          correctionReason: "資料を確認して同日訂正",
        })
      ).workRule!;
      await attendance.settings.cancelFuture(admin, {
        kind: "work_rule",
        id: f.w.id,
        effectiveFrom: input.effectiveFrom,
        expectedVersion: replaced.version,
        reason: "見送り",
      });
      expect((await attendance.settings.getWorkplace(admin, f.w.id)).workRule!.entries).toEqual(before.entries);
      await expect(
        attendance.settings.cancelFuture(admin, {
          kind: "work_rule",
          id: f.w.id,
          effectiveFrom: "2026-04-01",
          expectedVersion: replaced.version + 1,
          reason: "過去取消不可",
        }),
      ).rejects.toMatchObject({ code: "revision_must_be_future" });
    });
    it("[POL-005] 未来勤怠割当は他者が理由付きで同日訂正・取消でき、本人と旧版の変更を拒否する", async () => {
      const f = await fixture(),
        before = (await attendance.settings.getAssignment(admin, f.e.id.value))!;
      const input = {
        effectiveFrom: "2026-06-01",
        workSystemId: f.s.id,
        leaveGrantClass: "full",
        leaveGrantMethod: "hire_date",
        weeklyWorkdays: 5,
      };
      const planned = (await attendance.settings.setAssignment(admin, f.e.id.value, {
        ...input,
        expectedVersion: before.version,
      }))!;
      await expect(
        attendance.settings.setAssignment(f.member, f.e.id.value, {
          ...input,
          expectedVersion: planned.version,
          correctionReason: "本人不可",
        }),
      ).rejects.toThrow(P.ForbiddenError);
      const corrected = (await attendance.settings.setAssignment(admin, f.e.id.value, {
        ...input,
        expectedVersion: planned.version,
        correctionReason: "協定参照を追記",
        hourlyLeaveAgreement: { reference: "労使協定2026", yearStartMonthDay: "04-01", unitHours: 1, hoursPerDay: 8 },
      }))!;
      expect(corrected.entries.at(-1)!.hourlyLeaveAgreement?.reference).toBe("労使協定2026");
      await attendance.settings.cancelFuture(admin, {
        kind: "attendance_assignment",
        id: f.e.id.value,
        effectiveFrom: input.effectiveFrom,
        expectedVersion: corrected.version,
        reason: "適用を見送り",
      });
      expect((await attendance.settings.getAssignment(admin, f.e.id.value))!.entries).toEqual(before.entries);
    });
    it("[POL-005] 未参照の未来勤務制度を差替え・取消し、初回版取消と参照中の所定量変更を拒否する", async () => {
      const f = await fixture();
      const draft = await attendance.settings.createSystem(admin, {
        name: "予約制度",
        effectiveFrom: "2026-05-01",
        definition: fixed,
      });
      await expect(
        attendance.settings.cancelFuture(admin, {
          kind: "work_system",
          id: draft.id,
          effectiveFrom: "2026-05-01",
          expectedVersion: draft.version,
          reason: "初回は取消不可",
        }),
      ).rejects.toMatchObject({ code: "initial_setting_cancel_not_supported" });
      const planned = await attendance.settings.setSystem(admin, draft.id, {
        name: draft.name,
        effectiveFrom: "2026-06-01",
        definition: fixed,
        expectedVersion: draft.version,
      });
      const shifted: DefinitionInput = { ...fixed, schedule: { start: 28800, end: 61200, breakSeconds: 3600 } };
      const corrected = await attendance.settings.setSystem(admin, draft.id, {
        name: "訂正した予約制度",
        effectiveFrom: "2026-06-01",
        definition: shifted,
        expectedVersion: planned.version,
        correctionReason: "開始終業時刻の誤入力",
      });
      expect(corrected.entries.at(-1)!.schedule?.start).toBe(28800);
      await attendance.settings.cancelFuture(admin, {
        kind: "work_system",
        id: draft.id,
        effectiveFrom: "2026-06-01",
        expectedVersion: corrected.version,
        reason: "予約見送り",
      });
      expect((await attendance.settings.listSystems(admin)).find((system) => system.id === draft.id)!.entries).toEqual(
        draft.entries,
      );
      await expect(
        attendance.settings.setSystem(admin, f.s.id, {
          name: f.s.name,
          effectiveFrom: "2026-06-01",
          definition: { ...fixed, schedule: { start: 32400, end: 61200, breakSeconds: 3600 } },
          expectedVersion: f.s.version,
        }),
      ).rejects.toMatchObject({ code: "work_system_contract_change_requires_new_assignment" });
    });
    it("[POL-005] 同じ未来版への差替えと取消の競合は一方だけ成功し、失敗側の監査を残さない", async () => {
      const f = await fixture(),
        before = (await attendance.settings.getWorkplace(admin, f.w.id)).holidayCalendar!;
      const planned = (
        await attendance.settings.setCalendar(admin, f.w.id, {
          effectiveFrom: "2026-06-01",
          weekdays: [0, 6],
          includeNationalHolidays: false,
          expectedVersion: before.version,
        })
      ).holidayCalendar!;
      const auditBefore = await factory.begin().audit.countUnsealed(tenant);
      const outcomes = await Promise.allSettled([
        attendance.settings.setCalendar(admin, f.w.id, {
          effectiveFrom: "2026-06-01",
          weekdays: [0],
          includeNationalHolidays: false,
          expectedVersion: planned.version,
          correctionReason: "差替え",
        }),
        attendance.settings.cancelFuture(admin, {
          kind: "holiday_calendar",
          id: f.w.id,
          effectiveFrom: "2026-06-01",
          expectedVersion: planned.version,
          reason: "取消",
        }),
      ]);
      expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
      const rejected = outcomes.find((outcome) => outcome.status === "rejected");
      expect(rejected?.status === "rejected" && rejected.reason instanceof P.ConflictError).toBe(true);
      const after = (await attendance.settings.getWorkplace(admin, f.w.id)).holidayCalendar!;
      expect(after.version).toBe(planned.version + 1);
      expect(after.entries.length).toBe(outcomes[0].status === "fulfilled" ? 2 : 1);
      expect(await factory.begin().audit.countUnsealed(tenant)).toBe(auditBefore + 1);
    });
    it("[POL-005] 未来日の予約でもその月度が締め済みなら取消を拒否し、有効履歴を変えない", async () => {
      const f = await fixture(),
        before = (await attendance.settings.getWorkplace(admin, f.w.id)).holidayCalendar!;
      const planned = (
        await attendance.settings.setCalendar(admin, f.w.id, {
          effectiveFrom: "2026-06-01",
          weekdays: [0],
          includeNationalHolidays: false,
          expectedVersion: before.version,
        })
      ).holidayCalendar!;
      const tx = factory.begin(),
        period = await tx.closingPeriods.find(tenant, P.WorkplaceId.of(f.w.id), A.PayrollMonth.of("2026-06"));
      period!.close({ by: admin.userId, now: P.Timestamp.of(seconds) });
      tx.closingPeriods.update(period!);
      for (const event of period!.pullEvents()) tx.audit.append(P.auditRecordFromEvent(tenant, admin.userId, event));
      await tx.commit();
      await expect(
        attendance.settings.cancelFuture(admin, {
          kind: "holiday_calendar",
          id: f.w.id,
          effectiveFrom: "2026-06-01",
          expectedVersion: planned.version,
          reason: "締めを先に解除",
        }),
      ).rejects.toMatchObject({ code: "period_closed" });
      expect((await attendance.settings.getWorkplace(admin, f.w.id)).holidayCalendar).toEqual(planned);
    });
    // D1で2/3清算期間を保存・再読取するSQL往復を含むため、並列負荷時も検証を完了する上限。
    it("2か月・3か月フレックスは前月を読み、清算期間全体の所定時間を重複加算しない", async () => {
      for (const months of [2, 3]) {
        const f = await fixture({
          kind: "flex",
          schedule: null,
          flex: { settlementMonths: months, frameBasis: "statutory", contractSeconds: months * 160 * 3600 },
        });
        for (let m = 4; m < 4 + months; m++) {
          seconds = instant(`2026-0${m}-01`, 9);
          await punch(f.member, "clock_in");
          seconds = instant(`2026-0${m}-01`, 12);
          await punch(f.member, "break_start");
          seconds = instant(`2026-0${m}-01`, 13);
          await punch(f.member, "break_end");
          seconds = instant(`2026-0${m}-01`, 18);
          await punch(f.member, "clock_out");
        }
        const r = await report(f, `2026-0${3 + months}`);
        expect(r.flex!.settlementClosed).toBe(true);
        expect(r.flex!.settlementContractSeconds).toBe(months * 160 * 3600);
        expect(r.flex!.shortageSeconds).toBe(months * 152 * 3600);
      }
    }, 30_000);

    it("月途中の入社は入社前の所定を数えず、祝日データも暦に反映する", async () => {
      const f = await fixture(fixed, "2026-04-15", true);
      seconds = instant("2026-04-29", 9);
      await punch(f.member, "clock_in");
      seconds = instant("2026-04-29", 12);
      await punch(f.member, "break_start");
      seconds = instant("2026-04-29", 13);
      await punch(f.member, "break_end");
      seconds = instant("2026-04-29", 18);
      await punch(f.member, "clock_out");
      const r = await report(f);
      expect(r.totals.workedSeconds).toBe(8 * 3600);
      expect(r.totals.withinScheduledSeconds).toBe(0);
      expect(r.days.find((d) => d.date === "2026-04-01")!.workedSeconds).toBe(0);
    });
    it("個人情報は暗号化して保存し、期待版の一致と労務担当の権限を要求する", async () => {
      const f = await fixture(),
        p = await organization.setPersonnel(admin, f.e.id.value, {
          birthDate: "1990-01-01",
          gender: "male",
          address: "東京都",
          retireReason: null,
          expectedVersion: null,
        });
      expect(p!.version).toBe(1);
      const [row] = await h.executor.read(
        { tenantId: tenant.value },
        "SELECT address, birth_date FROM employee_personnel WHERE tenant_id = ? AND employee_id = ?",
        [tenant.value, f.e.id.value],
      );
      expect(row!.address).toMatch(/^v1\./);
      expect(row!.birth_date).toMatch(/^v1\./);
      await expect(
        organization.setPersonnel(admin, f.e.id.value, {
          birthDate: null,
          gender: null,
          address: null,
          retireReason: null,
          expectedVersion: null,
        }),
      ).rejects.toThrow(/stale_version/);
      await expect(organization.getPersonnel(f.member, f.e.id.value)).rejects.toThrow(/permission .* required/);
    });

    it("未来の暦の個別指定は監査つきで追加・削除できる", async () => {
      const f = await fixture(),
        o = await attendance.settings.setOverride(admin, f.w.id, { date: "2026-05-01", kind: "holiday" });
      expect(await attendance.settings.listOverrides(admin, f.w.id, { from: "2026-05-01", to: "2026-05-31" })).toEqual([
        o,
      ]);
      await attendance.settings.removeOverride(admin, f.w.id, { overrideId: o.id, date: o.date });
      expect(await attendance.settings.listOverrides(admin, f.w.id, { from: o.date, to: o.date })).toEqual([]);
      await expect(
        attendance.settings.removeOverride(admin, f.w.id, { overrideId: o.id, date: o.date }),
      ).rejects.toThrow(/calendar_override_not_found/);
      const before = await factory.begin().audit.countUnsealed(tenant);
      expect(
        await organization.setPersonnel(admin, f.e.id.value, {
          birthDate: null,
          gender: null,
          address: null,
          retireReason: null,
          expectedVersion: null,
        }),
      ).toBeNull();
      expect(await factory.begin().personnelRecords.findByEmployee(tenant, f.e.id)).toBeNull();
      expect(await factory.begin().audit.countUnsealed(tenant)).toBe(before);
    });
    it("変形制のシフトは期間開始前に保存・置換し、締め済みの月度では変更しない", async () => {
      const f = await fixture({ kind: "monthly_variable", schedule: null, flex: null });
      await expect(
        attendance.settings.assignShift(admin, f.e.id.value, {
          date: "2026-04-02",
          schedule: fixed.schedule,
          replacesId: null,
        }),
      ).rejects.toThrow(/shift_period_already_started/);
      const first = await attendance.settings.assignShift(admin, f.e.id.value, {
        date: "2026-05-01",
        schedule: fixed.schedule,
        replacesId: null,
      });
      const changed = await attendance.settings.assignShift(admin, f.e.id.value, {
        date: "2026-05-01",
        schedule: null,
        replacesId: first.id,
      });
      expect(changed.schedule).toBeNull();
      const tx = factory.begin(),
        period = (await tx.closingPeriods.find(tenant, P.WorkplaceId.of(f.w.id), A.PayrollMonth.of("2026-05")))!;
      period.close({ by: admin.userId, now: P.Timestamp.of(seconds) });
      tx.closingPeriods.update(period);
      await tx.commit();
      await expect(
        attendance.settings.assignShift(admin, f.e.id.value, {
          date: "2026-05-01",
          schedule: fixed.schedule,
          replacesId: changed.id,
        }),
      ).rejects.toThrow(/period_closed/);
    });

    it("変形制の勤務日と明示的な休日を区別して集計する", async () => {
      const f = await fixture({ kind: "monthly_variable", schedule: null, flex: null });
      await attendance.settings.assignShift(admin, f.e.id.value, {
        date: "2026-05-01",
        schedule: fixed.schedule,
        replacesId: null,
      });
      await attendance.settings.assignShift(admin, f.e.id.value, {
        date: "2026-05-04",
        schedule: null,
        replacesId: null,
      });
      seconds = instant("2026-05-01", 9);
      await punch(f.member, "clock_in");
      seconds = instant("2026-05-01", 12);
      await punch(f.member, "break_start");
      seconds = instant("2026-05-01", 13);
      await punch(f.member, "break_end");
      seconds = instant("2026-05-01", 18);
      await punch(f.member, "clock_out");
      const result = await report(f, "2026-05");
      expect(result.totals.withinScheduledSeconds).toBe(8 * 3600);
      expect(result.warnings.filter((w) => w.code === "variable_schedule_missing").map((w) => w.date)).not.toContain(
        "2026-05-04",
      );
      expect(result.warnings.filter((w) => w.code === "variable_schedule_missing").map((w) => w.date)).toContain(
        "2026-05-06",
      );
    });
    it("冪等キーの表は手書きSQLでも不正なキー・ハッシュ・応答を拒否する", async () => {
      const insert = (key: string, userId: string, hash: string, response: string, created: number) =>
        h.run(
          'INSERT INTO idempotency_keys (tenant_id,user_id,"key",request_hash,response,created_at) VALUES (?,?,?,?,?,?)',
          [tenant.value, userId, key, hash, response, created],
        );
      for (const [key, userId, hash, response, created] of [
        ["x".repeat(129), uuid(), "a".repeat(64), "{}", 100],
        ["不正", uuid(), "a".repeat(64), "{}", 100],
        [uuid(), "invalid", "a".repeat(64), "{}", 100],
        [uuid(), "a".repeat(36), "a".repeat(64), "{}", 100],
        [uuid(), uuid(), "x", "{}", 100],
        [uuid(), uuid(), "a".repeat(64), "[]", 100],
        [uuid(), uuid(), "a".repeat(64), "{}", -1],
      ] as const)
        await expect(insert(key, userId, hash, response, created)).rejects.toThrow(/check constraint/i);
    });
    it("夏時間を含む期間を固定オフセットで誤計算しない", async () => {
      const f = await fixture(),
        changing = createAttendance({
          uow: factory,
          clock,
          ids,
          time: { dateAt: time.dateAt, offsetAt: (at) => (at < instant("2026-04-10", 0) ? 32400 : 36000) },
          rules: (p) => createJpRules(p).workingTime,
          holidays: { isHoliday: () => false },
        });
      await expect(
        changing.monthly(f.member, { employeeId: f.e.id.value, workplaceId: f.w.id, month: "2026-04" }),
      ).rejects.toThrow(/timezone_transition_not_supported/);
    });
  });
}
