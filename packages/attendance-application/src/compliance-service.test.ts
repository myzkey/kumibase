import type { AgreementConditions, OvertimeLimitRules } from "@kumibase/attendance-compliance";
import * as A from "@kumibase/attendance-domain";
import { eachDate, startOfLocalDay, weekday } from "@kumibase/datetime";
import type { Actor } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";
import { describe, expect, it, vi } from "vitest";

import type { AttendanceDeps } from "./attendance.ts";
import { createComplianceService } from "./compliance-service.ts";
import type { MonthlyAttendance, ReportInput } from "./operations.ts";
import type { AttendanceUnitOfWork } from "./ports.ts";

const HOUR = 3600;
const uuid = () => crypto.randomUUID();
const instant = (date: string) => Date.parse(`${date}T12:00:00+09:00`) / 1000;
const limits: OvertimeLimitRules = {
  enforced: true,
  general: { monthly: 45 * HOUR, annual: 360 * HOUR },
  yearlyVariable: { monthly: 42 * HOUR, annual: 320 * HOUR },
  special: {
    monthlyWithHolidayBelow: 100 * HOUR,
    multiMonthAverageMax: 80 * HOUR,
    averageWindowMonths: { min: 2, max: 6 },
    annualMax: 720 * HOUR,
    monthsOverGeneralPerYear: 6,
  },
};
const readPort = <T extends object>(value: Partial<T>): T =>
  new Proxy(value, {
    get(target, key) {
      if (!(key in target)) throw new Error(`unexpected port access: ${String(key)}`);
      return Reflect.get(target, key);
    },
  }) as T;
const fixture = (options: { hire?: string; today?: string; closingDay?: number; agreementStart?: string } = {}) => {
  const tenantId = P.TenantId.of(uuid()),
    employeeId = P.EmployeeId.of(uuid()),
    workplaceId = P.WorkplaceId.of(uuid()),
    userId = P.UserId.of(uuid());
  const stamp = P.Timestamp.of(instant("2025-01-01"));
  const employee = P.Employee.register({
    id: employeeId,
    tenantId,
    code: P.EmployeeCode.of("E1"),
    name: P.PersonName.of("対象社員"),
    nameKana: null,
    hireDate: P.CalendarDate.of(options.hire ?? "2025-01-01"),
    now: stamp,
  });
  const workplace = P.Workplace.create({
    id: workplaceId,
    tenantId,
    name: P.WorkplaceName.of("本社"),
    specialMeasure: false,
    timeZone: P.TimeZone.of("Asia/Tokyo"),
    now: stamp,
  });
  const tenant = P.Tenant.create({
    id: tenantId,
    name: P.TenantName.of("会社"),
    size: P.EnterpriseSize.sme(),
    createdAt: stamp,
  });
  const employment = P.EmploymentHistory.start({
    employeeId,
    tenantId,
    hireDate: employee.hireDate,
    terms: { workplaceId, departmentId: null, jobTitle: null, employmentType: P.EmploymentType.of("regular") },
    now: stamp,
  });
  const rule = A.WorkRule.start({
    workplaceId,
    tenantId,
    effectiveFrom: P.CalendarDate.of(options.closingDay === 15 ? "2025-01-16" : "2025-01-01"),
    terms: {
      weekStart: A.DayOfWeek.of(1),
      closingDay: A.ClosingDay.of(options.closingDay ?? 0),
      autoDeductBreak: false,
      legalHoliday: A.LegalHolidayRule.weekday(A.DayOfWeek.of(0)),
    },
    now: stamp,
  });
  const currentStart = options.agreementStart ?? "2026-04-01";
  const agreement = (start: string) => {
    const a = A.OvertimeAgreement.draft({
      id: A.Agreement36Id.of(uuid()),
      tenantId,
      workplaceId,
      periodStart: P.CalendarDate.of(start),
      limits: A.OvertimeLimits.of({
        generalMonthly: A.WorkDuration.ofHours(45),
        generalAnnual: A.WorkDuration.ofHours(360),
        special: {
          monthlyWithHoliday: A.WorkDuration.ofHours(99),
          annual: A.WorkDuration.ofHours(720),
          maxMonthsOverGeneral: 6,
        },
        yearlyVariable: false,
      }),
      now: stamp,
    });
    a.file(P.CalendarDate.of(`${Number(start.slice(0, 4)) - 1}-12-01`), stamp);
    return a;
  };
  const agreements = [
    agreement(`${Number(currentStart.slice(0, 4)) - 1}${currentStart.slice(4)}`),
    agreement(currentStart),
  ];
  const conditionRecords = new Map<string, A.AgreementConditionsRecord>();
  const setConditions = (conditions: AgreementConditions) => {
    const current = agreements[1]!;
    conditionRecords.set(
      current.id.value,
      A.AgreementConditionsRecord.create({
        tenantId,
        agreementId: current.id,
        version: P.Version.initial(),
        conditions,
        reference: "届出済み日別休日条件の照合資料",
        reason: "独立した条件fixture",
        recordedAt: stamp,
        recordedBy: userId,
      }),
    );
  };
  setConditions({
    generalDailyOvertimeSeconds: 86400,
    specialDailyOvertimeSeconds: null,
    employeeIds: null,
    holidayWork: { maxDaysPerMonth: 31, maxSecondsPerDay: 86400, windows: [{ start: 0, end: 86400 }] },
  });
  const actorFor = (roles: string[], id: P.EmployeeId | null = employeeId, owner = tenantId): Actor => ({
    userId,
    email: P.EmailAddress.of("member@example.com"),
    membership: P.Membership.create({
      id: P.MembershipId.of(uuid()),
      tenantId: owner,
      userId,
      kind: P.MembershipKind.of(id ? "employee" : "external"),
      employeeId: id,
      roles: P.RoleSet.of(roles),
      createdAt: stamp,
    }),
  });
  const actor = actorFor(["member"]);
  let revision = 1;
  const commit = vi.fn<AttendanceUnitOfWork["commit"]>(async () => {});
  const latestConditions = vi.fn<AttendanceUnitOfWork["agreementConditions"]["latest"]>(async (t, id) =>
    t.equals(tenantId) ? (conditionRecords.get(id.value) ?? null) : null,
  );
  // 読取りポートのdouble。未使用の書込APIは用意せず、commitが呼ばれないことも検証する。
  const tx = readPort<AttendanceUnitOfWork>({
    employees: readPort<AttendanceUnitOfWork["employees"]>({
      findById: vi.fn<AttendanceUnitOfWork["employees"]["findById"]>(async (t: P.TenantId, id: P.EmployeeId) =>
        t.equals(tenantId) && id.equals(employeeId) ? employee : null,
      ),
    }),
    workplaces: readPort<AttendanceUnitOfWork["workplaces"]>({
      findById: vi.fn<AttendanceUnitOfWork["workplaces"]["findById"]>(async (t: P.TenantId, id: P.WorkplaceId) =>
        t.equals(tenantId) && id.equals(workplaceId) ? workplace : null,
      ),
    }),
    tenants: readPort<AttendanceUnitOfWork["tenants"]>({
      findById: vi.fn<AttendanceUnitOfWork["tenants"]["findById"]>(async (id: P.TenantId) =>
        id.equals(tenantId) ? tenant : null,
      ),
    }),
    employmentHistories: readPort<AttendanceUnitOfWork["employmentHistories"]>({
      findByEmployee: vi.fn<AttendanceUnitOfWork["employmentHistories"]["findByEmployee"]>(async () => employment),
    }),
    workRules: readPort<AttendanceUnitOfWork["workRules"]>({
      findByWorkplace: vi.fn<AttendanceUnitOfWork["workRules"]["findByWorkplace"]>(async () => rule),
    }),
    overtimeAgreements: readPort<AttendanceUnitOfWork["overtimeAgreements"]>({
      listByWorkplace: vi.fn<AttendanceUnitOfWork["overtimeAgreements"]["listByWorkplace"]>(async () => agreements),
    }),
    agreementConditions: readPort<AttendanceUnitOfWork["agreementConditions"]>({
      latest: latestConditions,
    }),
    revision: readPort<AttendanceUnitOfWork["revision"]>({
      read: vi.fn<AttendanceUnitOfWork["revision"]["read"]>(async () => revision),
    }),
    commit,
  });
  const uow = { begin: vi.fn<AttendanceDeps["uow"]["begin"]>(() => tx) };
  const deps: AttendanceDeps = {
    uow,
    clock: { now: () => instant(options.today ?? "2026-04-10") },
    ids: { next: uuid },
    time: { dateAt: (at) => new Date((at + 9 * HOUR) * 1000).toISOString().slice(0, 10), offsetAt: () => 9 * HOUR },
    holidays: { isHoliday: () => false },
    rules: () => {
      throw new Error("working rules are not used by this read service");
    },
    operationRules: {
      annualLeave: () => {
        throw new Error("annual leave rules are not used");
      },
      absence: () => {
        throw new Error("absence rules are not used");
      },
      overtime: () => ({ on: () => limits }),
    },
  };
  const values = new Map<
    string,
    { overtime: number; holiday?: number; warnings?: MonthlyAttendance["warnings"]; days?: MonthlyAttendance["days"] }
  >();
  const reports = vi.fn<(actor: Actor, input: ReportInput) => Promise<MonthlyAttendance>>(
    async (_actor: Actor, input: ReportInput): Promise<MonthlyAttendance> => {
      const parsed = A.PayrollMonth.of(input.month);
      const start = `${input.month}-01`,
        end = new Date(Date.UTC(parsed.year, parsed.month, 0)).toISOString().slice(0, 10);
      const { overtime, holiday = 0, warnings = [], days: suppliedDays } = values.get(input.month) ?? { overtime: 0 };
      const dates = eachDate(start, end),
        now = options.today ?? "2026-04-10";
      const distribute = (seconds: number, isHoliday: boolean) => {
        const result = new Map<string, number>();
        for (const date of dates.filter(
          (d) => d < now && d >= employee.hireDate.value && (weekday(d) === 0) === isHoliday,
        )) {
          const amount = Math.min(seconds, (isHoliday ? 12 : 13) * HOUR);
          result.set(date, amount);
          seconds -= amount;
        }
        if (seconds !== 0) throw new Error("fixture has more work than available past calendar dates");
        return result;
      };
      const ordinary = distribute(overtime, false),
        holidays = distribute(holiday, true);
      const days =
        suppliedDays ??
        dates.map((date) => {
          const ot = ordinary.get(date) ?? 0,
            hol = holidays.get(date) ?? 0,
            worked = ot + hol,
            at = startOfLocalDay(date, 9 * HOUR) + 9 * HOUR;
          return {
            date,
            workedSeconds: worked,
            legalHolidaySeconds: hol,
            lateNightSeconds: 0,
            recordedBreakSeconds: 0,
            deductedBreakSeconds: 0,
            withinScheduledSeconds: 0,
            extraWithinStatutorySeconds: 0,
            overtimeSeconds: ot,
            workIntervals: worked ? [{ start: at, end: at + worked }] : [],
          };
        });
      return {
        ...input,
        period: { start, end },
        workSystem: "fixed",
        isClosed: false,
        days,
        flex: null,
        warnings,
        totals: {
          workedSeconds: overtime + holiday,
          statutorySeconds: 0,
          withinScheduledSeconds: 0,
          extraWithinStatutorySeconds: 0,
          overtimeSeconds: overtime,
          overtimeOver60hSeconds: Math.max(0, overtime - 60 * HOUR),
          lateNightSeconds: 0,
          legalHolidaySeconds: holiday,
          paidLeaveSeconds: 0,
        },
      };
    },
  );
  const input = { employeeId: employeeId.value, workplaceId: workplaceId.value, month: "2026-04" };
  return {
    actor,
    actorFor,
    tx,
    uow,
    deps,
    reports,
    values,
    agreements,
    conditionRecords,
    setConditions,
    latestConditions,
    employeeId,
    workplaceId,
    tenantId,
    input,
    commit,
    changeRevision: () => {
      revision++;
    },
    service: createComplianceService(deps, reports),
  };
};

describe("日常の36協定評価（締め/通知送信なし）", () => {
  const conditions = (changes: Partial<AgreementConditions> = {}): AgreementConditions => ({
    generalDailyOvertimeSeconds: 2 * HOUR,
    specialDailyOvertimeSeconds: null,
    employeeIds: null,
    holidayWork: null,
    ...changes,
  });
  it("日別休日条件が欠けても既知の月100h違反を消さず未判定の理由を返す", async () => {
    const f = fixture();
    f.conditionRecords.clear();
    f.values.set("2026-04", { overtime: 100 * HOUR });
    const result = await f.service.evaluate(f.actor, f.input);
    expect(result.status).toBe("incomplete");
    expect(result.findings.map((finding) => finding.code)).toEqual(
      expect.arrayContaining(["agreement_conditions_missing", "law_monthly_100h"]),
    );
    expect(result.findings.find((finding) => finding.code === "agreement_conditions_missing")?.severity).toBe(
      "warning",
    );
    expect(f.commit).not.toHaveBeenCalled();
  });
  it("日別の許容上限丁度はchecked、1秒超は確認できた違反として返す", async () => {
    const f = fixture();
    f.setConditions(conditions());
    f.values.set("2026-04", { overtime: 2 * HOUR });
    expect(await f.service.evaluate(f.actor, f.input)).toMatchObject({ status: "checked", findings: [] });
    f.values.set("2026-04", { overtime: 2 * HOUR + 1 });
    const result = await f.service.evaluate(f.actor, f.input);
    expect(result.status).toBe("checked");
    expect(result.findings).toContainEqual({
      code: "daily_over_agreement",
      severity: "violation",
      periodStart: "2026-04-01",
      detail: { date: "2026-04-01", overtimeSeconds: 7201, limit: 7200, limitKind: "general" },
    });
    expect(f.latestConditions).toHaveBeenCalledWith(f.tenantId, f.agreements[1]!.id);
    expect(f.commit).not.toHaveBeenCalled();
  });
  it("特別日別値があっても発動日時を推測せず未確認warningにし特別値超過も残す", async () => {
    const f = fixture();
    f.setConditions(conditions({ specialDailyOvertimeSeconds: 4 * HOUR }));
    f.values.set("2026-04", { overtime: 3 * HOUR });
    const unconfirmed = await f.service.evaluate(f.actor, f.input);
    expect(unconfirmed.status).toBe("incomplete");
    expect(unconfirmed.findings.map((finding) => finding.code)).toEqual(["daily_special_clause_required"]);
    expect(unconfirmed.findings[0]?.severity).toBe("warning");
    f.values.set("2026-04", { overtime: 4 * HOUR + 1 });
    const exceeded = await f.service.evaluate(f.actor, f.input);
    expect(exceeded.status).toBe("incomplete");
    expect(exceeded.findings).toContainEqual(
      expect.objectContaining({
        code: "daily_over_agreement",
        severity: "violation",
        detail: expect.objectContaining({ overtimeSeconds: 14401, limit: 14400, limitKind: "special" }),
      }),
    );
    expect(exceeded.findings.some((finding) => finding.code === "daily_special_clause_required")).toBe(true);
    f.values.set("2026-04", { overtime: 100 * HOUR });
    const absolute = await f.service.evaluate(f.actor, f.input);
    expect(absolute.status).toBe("incomplete");
    expect(absolute.findings).toContainEqual(
      expect.objectContaining({ code: "law_monthly_100h", severity: "violation" }),
    );
  });
  it("実際の休日区間を照合し許容window終端から1秒外れた違反を返す", async () => {
    const f = fixture();
    const holidayWork = { maxDaysPerMonth: 1, maxSecondsPerDay: HOUR, windows: [{ start: 9 * HOUR, end: 10 * HOUR }] };
    f.setConditions(conditions({ holidayWork }));
    f.values.set("2026-04", { overtime: 0, holiday: HOUR });
    expect(await f.service.evaluate(f.actor, f.input)).toMatchObject({ status: "checked", findings: [] });
    f.setConditions(
      conditions({ holidayWork: { ...holidayWork, windows: [{ start: 9 * HOUR, end: 10 * HOUR - 1 }] } }),
    );
    const outside = await f.service.evaluate(f.actor, f.input);
    expect(outside.status).toBe("checked");
    expect(outside.findings).toContainEqual({
      code: "holiday_time_outside_agreement",
      severity: "violation",
      periodStart: "2026-04-01",
      detail: { date: "2026-04-05", outsideSeconds: 1 },
    });
    f.setConditions(conditions({ holidayWork: { ...holidayWork, maxSecondsPerDay: HOUR - 1 } }));
    expect((await f.service.evaluate(f.actor, f.input)).findings).toContainEqual(
      expect.objectContaining({
        code: "holiday_hours_over_agreement",
        detail: expect.objectContaining({ seconds: HOUR, limit: HOUR - 1 }),
      }),
    );
  });
  it("休日不可・休日上限日数・対象外社員を月年上限以内でも検出する", async () => {
    const f = fixture({ today: "2026-05-01" });
    f.values.set("2026-04", { overtime: 0, holiday: 13 * HOUR });
    f.setConditions(
      conditions({ holidayWork: { maxDaysPerMonth: 1, maxSecondsPerDay: 86400, windows: [{ start: 0, end: 86400 }] } }),
    );
    expect((await f.service.evaluate(f.actor, f.input)).findings).toContainEqual(
      expect.objectContaining({ code: "holiday_days_over_agreement", detail: { count: 2, limit: 1 } }),
    );
    f.setConditions(conditions());
    expect(
      (await f.service.evaluate(f.actor, f.input)).findings.filter(
        (finding) => finding.code === "holiday_work_not_permitted",
      ),
    ).toHaveLength(2);
    f.values.set("2026-04", { overtime: 1 });
    f.setConditions(conditions({ employeeIds: [uuid()] }));
    expect((await f.service.evaluate(f.actor, f.input)).findings).toContainEqual(
      expect.objectContaining({
        code: "agreement_employee_not_covered",
        severity: "violation",
        detail: { employeeId: f.employeeId.value },
      }),
    );
  });
  it("不完全な日別実績・休日量不一致を一般日別上限内と推測しない", async () => {
    const missing = fixture();
    missing.values.set("2026-04", { overtime: 0, days: [] });
    expect((await missing.service.evaluate(missing.actor, missing.input)).status).toBe("incomplete");
    const inconsistent = fixture();
    inconsistent.values.set("2026-04", { overtime: 0, holiday: HOUR });
    const original = inconsistent.reports.getMockImplementation()!;
    inconsistent.reports.mockImplementation(async (actor, input) => {
      const report = await original(actor, input);
      if (input.month === "2026-04") report.totals.legalHolidaySeconds++;
      return report;
    });
    expect((await inconsistent.service.evaluate(inconsistent.actor, inconsistent.input)).status).toBe("incomplete");
    const overtime = fixture();
    const coherent = overtime.reports.getMockImplementation()!;
    overtime.reports.mockImplementation(async (actor, input) => {
      const report = await coherent(actor, input);
      if (input.month === "2026-04") report.totals.overtimeSeconds++;
      return report;
    });
    expect((await overtime.service.evaluate(overtime.actor, overtime.input)).status).toBe("incomplete");
  });
  it("他テナントの条件レコードを利用せず条件読取後の世代変更も未判定にする", async () => {
    const foreign = fixture();
    foreign.conditionRecords.set(
      foreign.agreements[1]!.id.value,
      A.AgreementConditionsRecord.create({
        tenantId: P.TenantId.of(uuid()),
        agreementId: foreign.agreements[1]!.id,
        version: P.Version.initial(),
        conditions: conditions(),
        reference: "他社資料",
        reason: "他社版",
        recordedAt: P.Timestamp.of(1),
        recordedBy: P.UserId.of(uuid()),
      }),
    );
    await expect(foreign.service.evaluate(foreign.actor, foreign.input)).rejects.toMatchObject({
      code: "agreement_conditions_not_found",
    });
    const changed = fixture();
    changed.latestConditions.mockImplementation(async (_tenant, id) => {
      changed.changeRevision();
      return changed.conditionRecords.get(id.value) ?? null;
    });
    expect((await changed.service.evaluate(changed.actor, changed.input)).status).toBe("incomplete");
  });
  it("[LL-10.7] [AT-017] 本人照会で過去5月を含み、8割予兆と月途中予測を返す", async () => {
    const f = fixture();
    f.values.set("2026-04", { overtime: 36 * HOUR });
    const result = await f.service.evaluate(f.actor, f.input);
    expect(result.status).toBe("checked");
    expect(result.agreementId).toBe(f.agreements[1]!.id.value);
    expect(result.findings.map((finding) => finding.code)).toEqual(
      expect.arrayContaining(["approaching_monthly", "projected_monthly_over"]),
    );
    expect(f.reports.mock.calls.map(([, input]) => input.month)).toEqual([
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
      "2026-03",
      "2026-04",
    ]);
    expect(f.commit).not.toHaveBeenCalled();
  });

  it("[LL-10.4] [AT-017] 協定更新の3月90h+4月90hを落とさず平均違反として表示する", async () => {
    const f = fixture();
    f.values.set("2026-03", { overtime: 90 * HOUR });
    f.values.set("2026-04", { overtime: 90 * HOUR });
    const result = await f.service.evaluate(f.actor, f.input);
    expect(result.status).toBe("checked");
    expect(result.findings).toContainEqual(
      expect.objectContaining({
        code: "law_multi_month_average_80h",
        periodStart: "2026-04-01",
        detail: { months: 2, averageSeconds: 90 * HOUR },
      }),
    );
  });

  it("協定なし・未設定の法令・給与と36起算の相違は未判定とし正常扱いしない", async () => {
    const noAgreement = fixture();
    noAgreement.agreements.splice(0);
    expect(await noAgreement.service.evaluate(noAgreement.actor, noAgreement.input)).toMatchObject({
      status: "incomplete",
      agreementId: null,
      findings: [],
    });
    const noRules = fixture();
    delete noRules.deps.operationRules;
    expect((await noRules.service.evaluate(noRules.actor, noRules.input)).status).toBe("incomplete");
    const mismatch = fixture({ closingDay: 15, agreementStart: "2026-01-01" });
    expect((await mismatch.service.evaluate(mismatch.actor, mismatch.input)).status).toBe("incomplete");
    expect(mismatch.reports).not.toHaveBeenCalled();
  });

  it("[AT-017] 前職時間不明なら入社前を0hにせず未判定、明示参照があれば既知0の確認を使う", async () => {
    const f = fixture({ hire: "2026-04-01" });
    f.values.set("2026-04", { overtime: 36 * HOUR });
    const unknown = await f.service.evaluate(f.actor, f.input);
    expect(unknown.status).toBe("incomplete");
    expect(unknown.findings.map((finding) => finding.code)).toContain("history_incomplete");
    expect(f.reports.mock.calls.map(([, input]) => input.month)).toEqual(["2026-04"]);
    const confirmed = await f.service.evaluate(f.actor, {
      ...f.input,
      laborHistoryReference: "入社前5月の他社雇用なし本人申告2026-04-01",
    });
    expect(confirmed.status).toBe("checked");
    expect(confirmed.findings.map((finding) => finding.code)).toContain("approaching_monthly");
  });

  it("過去打刻不備・履歴読取不能・入力世代の変更は未判定へ伝える", async () => {
    const warnings = fixture();
    warnings.values.set("2026-03", { overtime: 0, warnings: [{ code: "missing_clock_out", date: "2026-03-01" }] });
    expect((await warnings.service.evaluate(warnings.actor, warnings.input)).status).toBe("incomplete");
    const missing = fixture();
    missing.reports.mockRejectedValueOnce(new P.ConflictError("attendance_not_effective"));
    expect((await missing.service.evaluate(missing.actor, missing.input)).status).toBe("incomplete");
    const changed = fixture();
    const original = changed.reports.getMockImplementation()!;
    changed.reports.mockImplementation(async (actor, input) => {
      changed.changeRevision();
      return original(actor, input);
    });
    expect((await changed.service.evaluate(changed.actor, changed.input)).status).toBe("incomplete");
  });

  it("[AT-037] [AT-038] selfの他人閲覧と他テナントのIDを拒否し、認可失敗を未判定に隠さない", async () => {
    const f = fixture();
    await expect(f.service.evaluate(f.actorFor(["member"], P.EmployeeId.of(uuid())), f.input)).rejects.toBeInstanceOf(
      P.ForbiddenError,
    );
    expect(f.uow.begin).not.toHaveBeenCalled();
    const foreign = f.actorFor(["admin"], null, P.TenantId.of(uuid()));
    await expect(f.service.evaluate(foreign, f.input)).rejects.toBeInstanceOf(P.NotFoundError);
    expect(f.reports).not.toHaveBeenCalled();
    f.reports.mockRejectedValueOnce(new P.ForbiddenError("permission_denied"));
    await expect(f.service.evaluate(f.actor, f.input)).rejects.toBeInstanceOf(P.ForbiddenError);
  });
});
