import * as A from "@kumibase/attendance-domain";
import { eachDate, weekday } from "@kumibase/datetime";
import { EmployeeId, TenantId, Timestamp } from "@kumibase/platform-domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { client, integrationHarnesses as harnesses, PASSWORD, SETUP_TOKEN, type Harness } from "./testing/http.ts";

const H = 3600;
const at = (value: string) => Date.parse(value + "+09:00") / 1000;
const review = {
  agreementReference: "試験用フレックス労使協定",
  rulesReference: "試験用就業規則",
  autonomousStartEnd: true,
  noCarry: true,
};
const definition = {
  kind: "flex",
  schedule: null,
  flex: {
    settlementMonths: 1,
    frameBasis: "statutory",
    contractSeconds: 160 * H,
    standardDaySeconds: 8 * H,
    operationReview: review,
  },
};

describe.each(harnesses)("one-month flex forecast HTTP (%s)", (_name, make) => {
  let h: Harness, admin: ReturnType<typeof client>, member: ReturnType<typeof client>;
  let employeeId: string, workplaceId: string, tenantId: string;
  const query = () => `/api/attendance/employees/${employeeId}/flex-forecast?workplaceId=${workplaceId}&month=2026-04`;
  const summaryQuery = (id = employeeId) => `/api/attendance/employees/${id}/forecast-summary?month=2026-04`;
  async function prepare(
    hireDate = "2026-04-01",
    hourly = false,
    systemDefinition: typeof definition & {
      flex: typeof definition.flex & {
        operationReview: typeof review & {
          settlementAnchorDate?: string;
          agreementFiledOn?: string;
          partialPeriodMethod?: "calendar_days";
        };
      };
    } = definition,
    recordWork = true,
  ) {
    h = await make();
    admin = client(h, "198.51.100.91");
    member = client(h, "198.51.100.92");
    const setup = await admin.call("POST", "/api/setup", {
      setupToken: SETUP_TOKEN,
      tenantName: "フレックス試験",
      adminEmail: "admin@example.test",
    });
    const accepted = await admin.call("POST", "/api/invitations/accept", {
      token: setup.json!.invitationToken,
      name: "管理者",
      password: PASSWORD,
    });
    tenantId = String(accepted.json!.tenantId);
    admin.setTenant(tenantId);
    member.setTenant(tenantId);
    employeeId = String(
      (
        await admin.call("POST", "/api/employees", {
          employeeCode: "F001",
          name: "フレックス社員",
          hireDate,
        })
      ).json!.id,
    );
    workplaceId = String(
      (await admin.call("POST", "/api/workplaces", { name: "本社", timeZone: "Asia/Tokyo", specialMeasure: false }))
        .json!.id,
    );
    const system = await admin.call("POST", "/api/attendance/work-systems", {
      name: "1か月フレックス",
      effectiveFrom: hireDate,
      definition: systemDefinition,
    });
    expect(system.status, JSON.stringify(system.json)).toBe(201);
    for (const [path, data] of [
      [
        `/api/workplaces/${workplaceId}/work-rule`,
        {
          effectiveFrom: hireDate.slice(0, 7) + "-01",
          weekStart: 1,
          closingDay: 0,
          autoDeductBreak: false,
          legalHoliday: { kind: "weekday", day: 0 },
          expectedVersion: null,
        },
      ],
      [
        `/api/workplaces/${workplaceId}/holiday-calendar`,
        {
          effectiveFrom: hireDate.slice(0, 7) + "-01",
          weekdays: [0, 6],
          includeNationalHolidays: false,
          expectedVersion: null,
        },
      ],
      [
        `/api/employees/${employeeId}/employment`,
        {
          effectiveFrom: hireDate,
          workplaceId,
          departmentId: null,
          jobTitle: null,
          employmentType: "regular",
          expectedVersion: null,
        },
      ],
      [
        `/api/employees/${employeeId}/attendance-assignment`,
        {
          effectiveFrom: hireDate,
          workSystemId: system.json!.id,
          weeklyWorkdays: 5,
          leaveGrantClass: "full",
          leaveGrantMethod: "hire_date",
          ...(hourly
            ? {
                hourlyLeaveAgreement: {
                  reference: "時間年休協定",
                  yearStartMonthDay: "04-01",
                  hoursPerDay: 8,
                  unitHours: 1,
                },
              }
            : {}),
          expectedVersion: null,
        },
      ],
    ] as const)
      expect((await admin.call("PUT", path, data)).status, path).toBe(200);
    expect(
      (
        await admin.call("POST", `/api/workplaces/${workplaceId}/supported-scope`, {
          conditions: {
            generalIndustry: true,
            ordinaryWorkers: true,
            noOtherEmployerHours: true,
            weeklyHoliday: true,
            hireDateLeave: true,
          },
          reference: "架空の試験用条件",
          idempotencyKey: "flex-scope",
        })
      ).status,
    ).toBe(200);
    if (!recordWork) h.setTime(at(hireDate + "T12:00:00"));
    const invitation = await admin.call("POST", "/api/invitations", {
      email: "member@example.test",
      kind: "employee",
      roles: ["member"],
      employeeId,
    });
    const token = String(invitation.json!.url).split("/invite/")[1];
    expect(
      (await member.call("POST", "/api/invitations/accept", { token, name: "本人", password: PASSWORD })).status,
    ).toBe(201);
    if (!recordWork) {
      h.setTime(at(hireDate + "T12:00:00"));
      await h.settle();
      return;
    }
    for (const [time, kind] of [
      ["09:00:00", "clock_in"],
      ["12:00:00", "break_start"],
      ["13:00:00", "break_end"],
      ["20:00:00", "clock_out"],
    ]) {
      h.setTime(at("2026-04-01T" + time));
      const punch = await member.call(
        "POST",
        "/api/attendance/punches",
        { kind, source: "web" },
        { "idempotency-key": "first-day-" + kind },
      );
      expect(punch.status, JSON.stringify(punch.json)).toBe(201);
    }
    h.setTime(at("2026-04-02T09:00:00"));
    expect(
      (
        await member.call(
          "POST",
          "/api/attendance/punches",
          { kind: "clock_in", source: "web" },
          { "idempotency-key": "today-start" },
        )
      ).status,
    ).toBe(201);
    h.setTime(at("2026-04-02T12:00:00"));
    await h.settle();
  }
  beforeEach(() => prepare(), 60_000);
  afterEach(async () => {
    await h?.settle();
    await h?.close();
  });

  const conditionsQuery = () => query().replace("flex-forecast", "flex-conditions");
  const conditions = () => ({
    start: "2026-04-01",
    end: "2026-04-30",
    contractSeconds: 130 * H,
    reference: "就業規則第10条と本人合意",
    segments: [
      { start: "2026-04-01", end: "2026-04-14", standardDaySeconds: 8 * H, suspended: false },
      { start: "2026-04-15", end: "2026-04-20", standardDaySeconds: 6 * H, suspended: true },
      { start: "2026-04-21", end: "2026-04-30", standardDaySeconds: 6 * H, suspended: false },
    ],
  });
  it("settles a reviewed workplace transfer separately without duplicating work or cancelling shortages against overtime", async () => {
    await h.close();
    await prepare("2026-04-01", false, {
      ...definition,
      flex: { ...definition.flex, operationReview: { ...review, partialPeriodMethod: "calendar_days" } },
    });
    const created = await admin.call("POST", "/api/workplaces", {
      name: "異動先",
      timeZone: "Asia/Tokyo",
      specialMeasure: false,
    });
    const destination = String(created.json!.id);
    for (const [path, data] of [
      [
        `/api/workplaces/${destination}/work-rule`,
        {
          effectiveFrom: "2026-04-01",
          weekStart: 1,
          closingDay: 0,
          autoDeductBreak: false,
          legalHoliday: { kind: "weekday", day: 0 },
          expectedVersion: null,
        },
      ],
      [
        `/api/workplaces/${destination}/holiday-calendar`,
        { effectiveFrom: "2026-04-01", weekdays: [0, 6], includeNationalHolidays: false, expectedVersion: null },
      ],
    ] as const)
      expect((await admin.call("PUT", path, data)).status).toBe(200);
    const old = await admin.call("GET", `/api/employees/${employeeId}/employment`);
    const moved = await admin.call("PUT", `/api/employees/${employeeId}/employment`, {
      effectiveFrom: "2026-04-15",
      workplaceId: destination,
      departmentId: null,
      jobTitle: null,
      employmentType: "regular",
      expectedVersion: old.json!.version,
    });
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    expect(
      (
        await member.call(
          "POST",
          "/api/attendance/punches",
          { kind: "clock_out", source: "web" },
          { "idempotency-key": "before-transfer-end" },
        )
      ).status,
    ).toBe(201);
    h.setTime(at("2026-04-16T12:00:00"));
    const source = await member.call("GET", query().replace("flex-forecast", "monthly"));
    const target = await member.call(
      "GET",
      query().replace("flex-forecast", "monthly").replace(workplaceId, destination),
    );
    expect(source.status, JSON.stringify(source.json)).toBe(200);
    expect(target.status, JSON.stringify(target.json)).toBe(200);
    expect(source.json).toMatchObject({
      totals: { workedSeconds: 13 * H },
      flex: { legalFrameSeconds: 80 * H, contractSeconds: Math.floor((160 * H * 14) / 30), settlementClosed: true },
    });
    expect(target.json).toMatchObject({
      totals: { workedSeconds: 0 },
      flex: {
        legalFrameSeconds: Math.floor((40 * H * 16) / 7),
        contractSeconds: Math.floor((160 * H * 16) / 30),
        settlementClosed: true,
      },
    });
    const overview = await admin.call("GET", summaryQuery());
    expect(overview.status, JSON.stringify(overview.json)).toBe(200);
    expect(overview.json).toMatchObject({
      actualSeconds: 13 * H,
      workplaces: expect.arrayContaining([
        expect.objectContaining({ workplaceId }),
        expect.objectContaining({ workplaceId: destination }),
      ]),
    });
  }, 60_000);
  it("distinguishes monthly statutory overtime from full-settlement prescribed excess for individual flex restrictions", async () => {
    await h.close();
    await prepare(
      "2026-04-01",
      false,
      {
        ...definition,
        flex: {
          ...definition.flex,
          settlementMonths: 3,
          contractSeconds: 480 * H,
          operationReview: { ...review, settlementAnchorDate: "2026-04-01", agreementFiledOn: "2026-04-01" },
        },
      },
      false,
    );
    const protection = {
      reference: "免除申出を確認",
      maternity: null,
      restrictions: [
        {
          kind: "no_prescribed_overtime",
          basis: "company",
          start: "2026-04-01",
          end: "2026-06-30",
          requestedOn: "2026-04-01",
          reference: "清算期間の所定外を免除",
          childBirthDate: null,
          annualStart: null,
        },
      ],
    };
    expect(
      (
        await admin.call("POST", `/api/attendance/employees/${employeeId}/work-protection`, {
          expectedVersion: null,
          conditions: protection,
        })
      ).status,
    ).toBe(200);
    h.setTime(at("2026-07-01T12:00:00"));
    const days = [
      ["2026-04-01", "2026-04-30", 25],
      ["2026-05-01", "2026-05-31", 15],
      ["2026-06-01", "2026-06-30", 10],
    ].flatMap(([start, end, count]) =>
      eachDate(String(start), String(end))
        .filter((day) => weekday(day) !== 0)
        .slice(0, Number(count)),
    );
    for (let index = 0; index < days.length; index += 10) {
      const tx = h.app.uow.begin();
      for (const day of days.slice(index, index + 10))
        for (const [kind, time] of [
          ["clock_in", "09:00:00"],
          ["break_start", "12:00:00"],
          ["break_end", "13:00:00"],
          ["clock_out", "20:00:00"],
        ])
          tx.punches.add(
            A.PunchEvent.record({
              id: A.PunchEventId.of(crypto.randomUUID()),
              tenantId: TenantId.of(tenantId),
              employeeId: EmployeeId.of(employeeId),
              kind: A.PunchKind.of(kind!),
              source: A.PunchSource.of("api"),
              occurredAt: Timestamp.of(at(day + "T" + time)),
              recordedAt: Timestamp.of(at("2026-07-01T12:00:00")),
            }),
          );
      await tx.commit();
    }
    const april = await member.call("GET", query().replace("flex-forecast", "monthly"));
    expect(april.status, JSON.stringify(april.json)).toBe(200);
    expect(april.json!.totals).toMatchObject({ overtimeSeconds: 250 * H - Math.floor((50 * H * 30) / 7) });
    expect(april.json!.warnings).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "protected_prescribed_overtime" })]),
    );
    expect(april.json!.warnings).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "work_protection_requires_review" })]),
    );
    const june = await member.call("GET", query().replace("flex-forecast", "monthly").replace("2026-04", "2026-06"));
    expect(june.status, JSON.stringify(june.json)).toBe(200);
    expect(june.json!.totals).toMatchObject({ overtimeSeconds: 0 });
    expect(june.json!.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "protected_prescribed_overtime",
          detail: { seconds: 20 * H, limitSeconds: 0 },
        }),
      ]),
    );
  }, 60_000);
  it("forecasts the full three-month cycle using the agreed anchor and settles only its final month", async () => {
    await h.close();
    await prepare("2026-04-01", false, {
      ...definition,
      flex: {
        ...definition.flex,
        settlementMonths: 3,
        contractSeconds: 480 * H,
        operationReview: { ...review, settlementAnchorDate: "2026-04-01", agreementFiledOn: "2026-04-01" },
      },
    });
    const result = await member.call("GET", query());
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    expect(result.json).toMatchObject({
      period: { start: "2026-04-01", end: "2026-06-30" },
      contractSeconds: 480 * H,
      legalFrameSeconds: 40 * H * 13,
    });
    expect(result.json!.days).toHaveLength(91);
    const monthly = await member.call("GET", query().replace("flex-forecast", "monthly"));
    expect(monthly.json!.flex).toMatchObject({ settlementClosed: false, shortageSeconds: 0, contractSeconds: 160 * H });
  }, 60_000);
  it("prorates a reviewed partial employment period without moving the company's settlement anchor", async () => {
    await h.close();
    await prepare(
      "2026-04-15",
      false,
      {
        ...definition,
        flex: { ...definition.flex, operationReview: { ...review, partialPeriodMethod: "calendar_days" } },
      },
      false,
    );
    const result = await member.call("GET", query());
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    expect(result.json).toMatchObject({
      contractSeconds: Math.floor((160 * H * 16) / 30),
      legalFrameSeconds: Math.floor((40 * H * 16) / 7),
    });
    expect(result.json!.days).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ date: "2026-04-01", suspended: true, plannedSeconds: 0 }),
        expect.objectContaining({ date: "2026-04-15", suspended: false, editable: true }),
      ]),
    );
  }, 60_000);
  it("settles actual flex overtime on mid-period retirement without applying a fixed-hours daily extension limit", async () => {
    await h.close();
    await prepare("2026-04-01", false, {
      ...definition,
      flex: { ...definition.flex, operationReview: { ...review, partialPeriodMethod: "calendar_days" } },
    });
    expect(
      (
        await member.call(
          "POST",
          "/api/attendance/punches",
          { kind: "clock_out", source: "web" },
          { "idempotency-key": "retirement-finish" },
        )
      ).status,
    ).toBe(201);
    const path = `/api/attendance/employees/${employeeId}/retirement`;
    expect(
      (await member.call("POST", path, { date: "2026-04-02", reference: "本人申出を確認", expectedVersion: 1 })).status,
    ).toBe(403);
    const retired = await admin.call("POST", path, {
      date: "2026-04-02",
      reference: "本人申出と退職手続を確認",
      expectedVersion: 1,
    });
    expect(retired.status, JSON.stringify(retired.json)).toBe(200);
    const agreement = await admin.call("POST", "/api/attendance/agreements", {
      workplaceId,
      periodStart: "2026-04-01",
      generalMonthly: 45 * H,
      generalAnnual: 360 * H,
      special: null,
      filedOn: "2026-04-01",
    });
    expect(agreement.status, JSON.stringify(agreement.json)).toBe(200);
    const agreementConditions = await admin.call(
      "POST",
      `/api/attendance/agreements/${String(agreement.json!.id)}/conditions`,
      {
        expectedVersion: null,
        reference: "届出済み協定原本",
        reason: "対象者・休日条件を確認",
        conditions: {
          generalDailyOvertimeSeconds: 0,
          specialDailyOvertimeSeconds: null,
          employeeIds: [employeeId],
          holidayWork: null,
        },
      },
    );
    expect(agreementConditions.status, JSON.stringify(agreementConditions.json)).toBe(200);
    const result = await member.call("GET", query().replace("flex-forecast", "monthly"));
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    expect(result.json).toMatchObject({
      totals: { overtimeSeconds: 13 * H - Math.floor((40 * H * 2) / 7) },
      flex: { settlementClosed: true, legalFrameSeconds: Math.floor((40 * H * 2) / 7) },
    });
    h.setTime(at("2026-05-01T12:00:00"));
    const closed = await admin.call("POST", "/api/attendance/closing/close", {
      workplaceId,
      month: "2026-04",
      laborHistoryReference: "前職・他社雇用の通算なしを本人と資料で確認",
    });
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    const changed = await admin.call("POST", path, { date: "2026-04-03", reference: "訂正申出", expectedVersion: 2 });
    expect(changed.status).toBe(409);
  }, 60_000);
  it("closes reviewed flex attendance and exports settlement quantities from its immutable snapshot", async () => {
    expect(
      (
        await member.call(
          "POST",
          "/api/attendance/punches",
          { kind: "clock_out", source: "web" },
          { "idempotency-key": "finish-april2" },
        )
      ).status,
    ).toBe(201);
    const absence = await admin.call("POST", `/api/attendance/employees/${employeeId}/absences`, {
      kind: "company_shutdown",
      start: "2026-04-03",
      end: "2026-04-30",
      unit: "day",
      secondsPerDay: null,
      paid: false,
      companyDeemsAttendance: true,
      reference: "会社規程による休業",
      contractTreatment: "exclude",
    });
    expect(absence.status, JSON.stringify(absence.json)).toBe(200);
    h.setTime(at("2026-05-01T12:00:00"));
    const closed = await admin.call("POST", "/api/attendance/closing/close", { workplaceId, month: "2026-04" });
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    const frozen = await member.call("GET", query().replace("flex-forecast", "monthly"));
    expect(frozen.json).toMatchObject({ isClosed: true, flex: { settlementClosed: true } });
    const payroll = await admin.call("GET", `/api/attendance/exports/payroll?workplaceId=${workplaceId}&month=2026-04`);
    expect(payroll.status, JSON.stringify(payroll.json)).toBe(200);
    expect(payroll.json!.content).toContain("flexSettlementClosed");
    expect(payroll.json!.content).toContain("kumibase.seconds.v3");
  }, 60_000);
  it("persists reduced hours, suspension and return to work with version checks and read-only employee access", async () => {
    expect((await member.call("GET", conditionsQuery())).json).toMatchObject({ version: null, conditions: null });
    const profile = conditions();
    expect((await member.call("POST", conditionsQuery(), { expectedVersion: null, conditions: profile })).status).toBe(
      403,
    );
    const saved = await admin.call("POST", conditionsQuery(), { expectedVersion: null, conditions: profile });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect(saved.json).toMatchObject({ version: 1, conditions: profile });
    expect((await member.call("GET", conditionsQuery())).json).toMatchObject({ version: 1, conditions: profile });
    const result = await member.call("GET", query());
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    expect(result.json).toMatchObject({
      contractSeconds: 130 * H,
      legalFrameSeconds: Math.floor((40 * H * 30) / 7),
      days: expect.arrayContaining([
        expect.objectContaining({ date: "2026-04-15", suspended: true, editable: false, plannedSeconds: 0 }),
        expect.objectContaining({ date: "2026-04-21", suspended: false, standardDaySeconds: 6 * H }),
      ]),
    });
    const monthly = await member.call("GET", query().replace("flex-forecast", "monthly"));
    expect(monthly.status).toBe(200);
    expect(monthly.json!.flex).toMatchObject({ contractSeconds: 130 * H });
    expect((await admin.call("POST", conditionsQuery(), { expectedVersion: null, conditions: profile })).status).toBe(
      409,
    );
    expect((await admin.call("POST", conditionsQuery(), { expectedVersion: 1, conditions: null })).json).toMatchObject({
      version: 2,
      conditions: null,
    });
    expect((await member.call("GET", query())).json!.contractSeconds).toBe(160 * H);
    // A different month never inherits the one-off reduction.
    expect((await admin.call("GET", conditionsQuery().replace("2026-04", "2026-05"))).json).toMatchObject({
      version: null,
      conditions: null,
    });
  });
  it("rejects gaps, overlaps, impossible dates, excessive totals and suspension over actual work", async () => {
    for (const profile of [
      { ...conditions(), contractSeconds: 161 * H },
      { ...conditions(), reference: " " },
      {
        ...conditions(),
        segments: [{ ...conditions().segments[0], end: "2026-04-30" }, ...conditions().segments.slice(1)],
      },
      { ...conditions(), start: "2026-04-02" },
    ]) {
      expect((await admin.call("POST", conditionsQuery(), { expectedVersion: null, conditions: profile })).status).toBe(
        400,
      );
    }
    const profile = {
      ...conditions(),
      contractSeconds: 0,
      segments: [{ start: "2026-04-01", end: "2026-04-30", standardDaySeconds: 6 * H, suspended: true }],
    };
    expect((await admin.call("POST", conditionsQuery(), { expectedVersion: null, conditions: profile })).status).toBe(
      200,
    );
    expect((await member.call("GET", query())).status).toBe(409);
  });
  it("allows only one concurrent version and keeps the original reviewed conditions", async () => {
    const profiles = [conditions(), { ...conditions(), contractSeconds: 120 * H }];
    const results = await Promise.all(
      profiles.map((profile) => admin.call("POST", conditionsQuery(), { expectedVersion: null, conditions: profile })),
    );
    expect(results.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([200, 409]);
    const current = await member.call("GET", conditionsQuery());
    expect(current.json!.version).toBe(1);
    const profile = current.json!.conditions;
    expect((await admin.call("POST", conditionsQuery(), { expectedVersion: 1, conditions: null })).status).toBe(200);
    const record = await h.app.uow
      .begin()
      .flexPeriodConditions.find(
        TenantId.of(tenantId),
        (await h.app.uow.begin().employees.listByTenant(TenantId.of(tenantId))).find((e) => e.id.value === employeeId)!
          .id,
        (await h.app.uow.begin().workplaces.listByTenant(TenantId.of(tenantId))).find(
          (w) => w.id.value === workplaceId,
        )!.id,
        "2026-04",
      );
    expect(record?.version).toBe(2);
    expect(profile).toMatchObject({ reference: conditions().reference });
  });
  it("blocks annual leave during profile suspension before reserving or approving it", async () => {
    await h.close();
    await prepare("2025-10-01");
    expect(
      (
        await admin.call("POST", `/api/attendance/employees/${employeeId}/leave/grants`, {
          date: "2026-04-01",
          days: 10,
          reason: "法定付与・出勤率確認",
          attended: 100,
          workdays: 100,
        })
      ).status,
    ).toBe(200);
    const profile = conditions();
    expect((await admin.call("POST", conditionsQuery(), { expectedVersion: null, conditions: profile })).status).toBe(
      200,
    );
    const submitted = await member.call("POST", "/api/attendance/requests", {
      employeeId,
      date: "2026-04-15",
      type: "leave",
      reason: "休職日の年休",
      unit: "day",
    });
    expect(submitted.status, JSON.stringify(submitted.json)).toBe(400);
    expect(submitted.json).toMatchObject({ code: "leave_requires_scheduled_workday" });
    expect((await admin.call("POST", conditionsQuery(), { expectedVersion: 1, conditions: null })).status).toBe(200);
    const request = await member.call("POST", "/api/attendance/requests", {
      employeeId,
      date: "2026-04-15",
      type: "leave",
      reason: "勤務日の年休",
      unit: "day",
    });
    expect(request.status).toBe(200);
    expect((await admin.call("POST", conditionsQuery(), { expectedVersion: 2, conditions: profile })).status).toBe(409);
    const approved = await admin.call("POST", `/api/attendance/requests/${String(request.json!.id)}/decision`, {
      expectedVersion: request.json!.version,
      decision: "approve",
    });
    expect(approved.status, JSON.stringify(approved.json)).toBe(200);
    expect((await admin.call("POST", conditionsQuery(), { expectedVersion: 2, conditions: profile })).status).toBe(409);
  }, 60_000);
  it("stores individual restrictions privately and surfaces actual-work violations without deleting punches", async () => {
    const path = `/api/attendance/employees/${employeeId}/work-protection`;
    const restrictions = {
      reference: "個別確認資料",
      maternity: null,
      restrictions: [
        {
          kind: "no_work",
          basis: "company",
          start: "2026-04-01",
          end: "2026-04-30",
          requestedOn: "2026-04-01",
          reference: "本人合意の休業",
          childBirthDate: null,
          annualStart: null,
        },
      ],
    };
    expect((await member.call("POST", path, { expectedVersion: null, conditions: restrictions })).status).toBe(403);
    const saved = await admin.call("POST", path, { expectedVersion: null, conditions: restrictions });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect(saved.json).toMatchObject({ version: 1, conditions: restrictions });
    const stored = await h.readSql(
      { tenantId },
      "SELECT conditions FROM work_protections WHERE tenant_id = ? AND employee_id = ?",
      [tenantId, employeeId],
    );
    expect(stored[0]?.conditions).toMatch(/encryptedConditions/);
    expect(stored[0]?.conditions).not.toContain("個別確認資料");
    expect(stored[0]?.conditions).not.toContain("no_work");

    expect((await member.call("GET", path)).status).toBe(200);
    const advisor = client(h, "198.51.100.97");
    advisor.setTenant(tenantId);
    const invite = await admin.call("POST", "/api/invitations", {
      email: "advisor@example.test",
      kind: "external",
      roles: ["advisor"],
    });
    expect(invite.status).toBe(201);
    const token = String(invite.json!.url).split("/invite/")[1];
    expect(
      (await advisor.call("POST", "/api/invitations/accept", { token, name: "外部担当", password: PASSWORD })).status,
    ).toBe(201);
    expect((await advisor.call("GET", path)).status).toBe(403);

    const report = await member.call("GET", query().replace("flex-forecast", "monthly"));
    expect(report.status, JSON.stringify(report.json)).toBe(200);
    expect(report.json).toMatchObject({
      warnings: expect.arrayContaining([
        expect.objectContaining({ code: "protected_work_prohibited", date: "2026-04-01" }),
      ]),
    });
    expect((await admin.call("POST", path, { expectedVersion: null, conditions: restrictions })).status).toBe(409);
    const concurrent = await Promise.all(
      ["確認資料A", "確認資料B"].map((reference) =>
        admin.call("POST", path, { expectedVersion: 1, conditions: { ...restrictions, reference } }),
      ),
    );
    expect(concurrent.map((result) => result.status).toSorted((a, b) => a - b)).toEqual([200, 409]);
    expect((await member.call("GET", path)).json).toMatchObject({ version: 2 });
  });
  it("calculates maternity dates and synchronises absence records atomically", async () => {
    const path = `/api/attendance/employees/${employeeId}/work-protection`;
    const maternity = {
      dueDate: "2026-04-01",
      birthDate: "2026-04-01",
      multipleBirths: false,
      prenatalStart: null,
      requestedOn: "2026-04-01",
      earlyReturnDate: null,
      medicalDate: null,
      medicalReference: null,
      dutiesReference: null,
      paid: false,
      contractTreatment: "exclude",
    };
    const saved = await admin.call("POST", path, {
      expectedVersion: null,
      conditions: { reference: "産休申出・出生日確認", restrictions: [], maternity },
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect(saved.json).toMatchObject({
      maternityPeriod: {
        start: "2026-04-02",
        end: "2026-05-27",
        earliestReturnDate: "2026-05-14",
        ordinaryReturnDate: "2026-05-28",
      },
    });
    const absences = await member.call("GET", `/api/attendance/employees/${employeeId}/absences`);
    const listed = absences.json as unknown;
    expect(Array.isArray(listed)).toBe(true);
    if (!Array.isArray(listed)) throw new Error("expected absence array");
    expect(listed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "maternity",
          start: "2026-04-02",
          end: "2026-05-27",
          attendanceTreatment: "deemed",
        }),
      ]),
    );
    const row: unknown = listed[0];
    if (!row || typeof row !== "object" || !("id" in row) || typeof row.id !== "string")
      throw new Error("expected absence identity");
    expect(
      (
        await admin.call("POST", `/api/attendance/employees/${employeeId}/absences/cancel`, {
          id: row.id,
          reason: "個別取消し不可",
        })
      ).status,
    ).toBe(409);
    const invalid = await admin.call("POST", path, {
      expectedVersion: 1,
      conditions: {
        reference: "早期復職確認",
        restrictions: [],
        maternity: {
          ...maternity,
          earlyReturnDate: "2026-05-13",
          medicalDate: "2026-04-02",
          medicalReference: "医師確認",
          dutiesReference: "対象業務",
        },
      },
    });
    expect(invalid.status).toBe(400);
    expect((await member.call("GET", path)).json!.version).toBe(1);
  }, 60_000);
  it("credits hourly annual leave at the effective reduced standard and accepts reviewed hourly absence", async () => {
    await h.close();
    await prepare("2025-10-01", true);
    expect(
      (
        await admin.call("POST", `/api/attendance/employees/${employeeId}/leave/grants`, {
          date: "2026-04-01",
          days: 10,
          reason: "法定初回付与",
          attended: 100,
          workdays: 100,
        })
      ).status,
    ).toBe(200);
    const profile = {
      ...conditions(),
      segments: [
        { start: "2026-04-01", end: "2026-04-14", standardDaySeconds: 8 * H, suspended: false },
        { start: "2026-04-15", end: "2026-04-30", standardDaySeconds: 6 * H, suspended: false },
      ],
    };
    expect((await admin.call("POST", conditionsQuery(), { expectedVersion: null, conditions: profile })).status).toBe(
      200,
    );
    const request = await member.call("POST", "/api/attendance/requests", {
      employeeId,
      date: "2026-04-16",
      type: "leave",
      reason: "時間年休",
      unit: "hours",
      hours: 2,
    });
    expect(request.status, JSON.stringify(request.json)).toBe(200);
    const approved = await admin.call("POST", `/api/attendance/requests/${String(request.json!.id)}/decision`, {
      expectedVersion: request.json!.version,
      decision: "approve",
    });
    expect(approved.status, JSON.stringify(approved.json)).toBe(200);
    const absence = {
      start: "2026-04-16",
      end: "2026-04-16",
      kind: "care_leave",
      paid: false,
      companyDeemsAttendance: false,
      reference: "確認済み時間休業",
      unit: "hours",
      secondsPerDay: H,
      contractTreatment: "exclude",
    };
    const recorded = await admin.call("POST", `/api/attendance/employees/${employeeId}/absences`, absence);
    expect(recorded.status, JSON.stringify(recorded.json)).toBe(200);
    const forecast = await member.call("GET", query());
    expect(forecast.status, JSON.stringify(forecast.json)).toBe(200);
    expect(forecast.json).toMatchObject({
      contractSeconds: 130 * H,
      days: expect.arrayContaining([
        expect.objectContaining({
          date: "2026-04-16",
          standardDaySeconds: 6 * H,
          paidLeaveSeconds: 2 * H,
          absenceSeconds: H,
          absent: false,
        }),
      ]),
    });
    expect(
      (
        await admin.call("POST", `/api/attendance/employees/${employeeId}/absences`, {
          ...absence,
          secondsPerDay: 5 * H,
        })
      ).status,
    ).toBe(409);
  }, 60_000);
  it("applies a reviewed multi-month absence to each payroll month without duplicate monthly setup", async () => {
    const recorded = await admin.call("POST", `/api/attendance/employees/${employeeId}/absences`, {
      start: "2026-04-15",
      end: "2026-05-31",
      kind: "childcare",
      paid: false,
      companyDeemsAttendance: false,
      reference: "休業期間と契約控除の確認",
      unit: "day",
      secondsPerDay: null,
      contractTreatment: "exclude",
    });
    expect(recorded.status, JSON.stringify(recorded.json)).toBe(200);
    const april = await member.call("GET", query());
    expect(april.status, JSON.stringify(april.json)).toBe(200);
    expect(Number(april.json!.contractSeconds)).toBeLessThan(160 * H);
    h.setTime(at("2026-04-02T18:00:00"));
    expect(
      (
        await member.call(
          "POST",
          "/api/attendance/punches",
          { kind: "clock_out", source: "web" },
          { "idempotency-key": "end-before-leave" },
        )
      ).status,
    ).toBe(201);
    h.setTime(at("2026-05-02T12:00:00"));
    const may = await member.call("GET", query().replace("2026-04", "2026-05"));
    expect(may.status, JSON.stringify(may.json)).toBe(200);
    expect(may.json).toMatchObject({ contractSeconds: 0, projectedActualSeconds: 0, projectedShortageSeconds: 0 });
  }, 60_000);
  it("returns a read-only admin summary and rejects self-only viewers before employee lookup", async () => {
    const tenant = TenantId.of(tenantId),
      revision = await h.app.uow.begin().revision.read(tenant);
    const response = await admin.call("GET", summaryQuery());
    expect(response.status, JSON.stringify(response.json)).toBe(200);
    expect(response.json).toMatchObject({
      employeeId,
      employeeCode: "F001",
      employeeName: "フレックス社員",
      workplaceId,
      workplaceName: "本社",
      month: "2026-04",
      status: "ready",
      reasonCode: null,
      actualSeconds: 13 * H,
      projectedShortageSeconds: 0,
      projectedOvertimeSeconds: 220 * H - Math.floor((40 * H * 30) / 7),
    });
    expect(await h.app.uow.begin().revision.read(tenant)).toBe(revision);
    expect((await member.call("GET", summaryQuery())).status).toBe(403);
    expect((await member.call("GET", summaryQuery(crypto.randomUUID()))).status).toBe(403);
    expect((await admin.call("GET", summaryQuery(crypto.randomUUID()))).status).toBe(404);
    admin.setTenant(crypto.randomUUID());
    // Unknown tenant selections conceal tenant existence with 404.
    expect((await admin.call("GET", summaryQuery())).status).toBe(404);
  });
  it("allows HR to view summaries without an employee link", async () => {
    const hr = client(h, "198.51.100.93");
    hr.setTenant(tenantId);
    const invitation = await admin.call("POST", "/api/invitations", {
      email: "hr@example.test",
      kind: "external",
      roles: ["hr"],
    });
    expect(invitation.status).toBe(201);
    const token = String(invitation.json!.url).split("/invite/")[1];
    expect(
      (await hr.call("POST", "/api/invitations/accept", { token, name: "労務担当", password: PASSWORD })).status,
    ).toBe(201);
    expect((await hr.call("GET", summaryQuery())).json).toMatchObject({
      employeeId,
      status: "ready",
      actualSeconds: 13 * H,
    });
  });
  it("keeps unavailable calculations null instead of reporting zero", async () => {
    const unconfigured = await admin.call("POST", "/api/employees", {
      employeeCode: "F002",
      name: "未設定社員",
      hireDate: "2026-04-01",
    });
    expect((await admin.call("GET", summaryQuery(String(unconfigured.json!.id)))).json).toMatchObject({
      status: "unconfigured",
      workplaceId: null,
      actualSeconds: null,
      projectedOvertimeSeconds: null,
      projectedShortageSeconds: null,
    });
    h.setTime(at("2026-04-03T12:00:00"));
    expect((await admin.call("GET", summaryQuery())).json).toMatchObject({
      status: "review_required",
      reasonCode: "flex_forecast_incomplete_records",
      actualSeconds: null,
      projectedOvertimeSeconds: null,
      projectedShortageSeconds: null,
    });
  });
  it("lists fixed-hour and future employees explicitly without calculating a flex forecast", async () => {
    const system = await admin.call("POST", "/api/attendance/work-systems", {
      name: "固定勤務",
      effectiveFrom: "2026-04-01",
      definition: { kind: "fixed", schedule: { start: 32400, end: 64800, breakSeconds: 3600 } },
    });
    for (const [code, hireDate, status] of [
      ["F003", "2026-04-01", "unsupported"],
      ["F004", "2026-05-01", "not_active"],
    ] as const) {
      const employee = await admin.call("POST", "/api/employees", { employeeCode: code, name: code, hireDate });
      const id = String(employee.json!.id);
      expect(
        (
          await admin.call("PUT", `/api/employees/${id}/employment`, {
            effectiveFrom: hireDate,
            workplaceId,
            departmentId: null,
            jobTitle: null,
            employmentType: "regular",
            expectedVersion: null,
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await admin.call("PUT", `/api/employees/${id}/attendance-assignment`, {
            effectiveFrom: hireDate,
            workSystemId: system.json!.id,
            weeklyWorkdays: 5,
            leaveGrantClass: "full",
            leaveGrantMethod: "hire_date",
            expectedVersion: null,
          })
        ).status,
      ).toBe(200);
      const result = await admin.call("GET", summaryQuery(id));
      expect(result.status, JSON.stringify(result.json)).toBe(200);
      expect(result.json).toMatchObject({
        employeeId: id,
        status,
        projectedOvertimeSeconds: null,
        projectedShortageSeconds: null,
      });
    }
  });

  it("shows a numerical overtime forecast before actual statutory overtime, including ongoing work", async () => {
    const response = await member.call("GET", query());
    expect(response.status, JSON.stringify(response.json)).toBe(200);
    expect(response.json).toMatchObject({
      actualSeconds: 13 * H,
      paceSeconds: 10 * H,
      projectedActualSeconds: 220 * H,
      projectedOvertimeSeconds: 220 * H - Math.floor((40 * H * 30) / 7),
      status: "ready",
    });
    const systems = await admin.call("GET", "/api/attendance/work-systems");
    expect(systems.json).toMatchObject([
      { entries: [{ flex: { operationReview: review, standardDaySeconds: 8 * H } }] },
    ]);
    h.setTime(at("2026-04-02T12:05:00"));
    expect((await member.call("GET", query())).json).toMatchObject({
      actualSeconds: 13 * H + 300,
      projectedActualSeconds: 220 * H,
    });
  });
  it("recalculates changed plans without writing punches, requests or business revisions", async () => {
    const t = TenantId.of(tenantId);
    const revision = await h.app.uow.begin().revision.read(t);
    const before = await h.app.uow.begin().punches.listByEmployee(
      t,
      (await h.app.uow.begin().employees.listByTenant(t))[0]!.id,
      // Read the actual persisted events, not the temporary clock-out used for forecasting.
      Timestamp.of(at("2026-04-01T00:00:00")),
      Timestamp.of(at("2026-05-01T00:00:00")),
    );
    const plans = eachDate("2026-04-02", "2026-04-30").map((date) => ({ date, seconds: 0 }));
    const response = await member.call("POST", query(), { plans });
    expect(response.status, JSON.stringify(response.json)).toBe(200);
    expect(response.json).toMatchObject({
      projectedActualSeconds: 13 * H,
      projectedOvertimeSeconds: 0,
      projectedShortageSeconds: 147 * H,
    });
    expect(await h.app.uow.begin().revision.read(t)).toBe(revision);
    expect(before).toHaveLength(5);
    const after = await member.call(
      "GET",
      `/api/attendance/employees/${employeeId}/punches?from=${at("2026-04-01T00:00:00")}&to=${at("2026-05-01T00:00:00")}`,
    );
    expect(after.json).toHaveLength(5);
  });
  it("marks elapsed missing workdays without marking weekends or the current day", async () => {
    h.setTime(at("2026-04-02T18:00:00"));
    expect(
      (
        await member.call(
          "POST",
          "/api/attendance/punches",
          { kind: "clock_out", source: "web" },
          { "idempotency-key": "close-before-gap" },
        )
      ).status,
    ).toBe(201);
    h.setTime(at("2026-04-06T12:00:00"));
    const result = await member.call("GET", query());
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    expect(result.json).toMatchObject({
      status: "provisional",
      days: expect.arrayContaining([
        expect.objectContaining({ date: "2026-04-02", missingRecord: false, recordedSeconds: 9 * H }),
        expect.objectContaining({ date: "2026-04-03", missingRecord: true }),
        expect.objectContaining({ date: "2026-04-04", missingRecord: false, scheduledHoliday: true }),
        expect.objectContaining({ date: "2026-04-05", missingRecord: false, legalHoliday: true }),
        expect.objectContaining({ date: "2026-04-06", missingRecord: false, editable: true }),
      ]),
    });
  });
  it("does not turn an ongoing break into work when estimating through the current time", async () => {
    expect(
      (
        await member.call(
          "POST",
          "/api/attendance/punches",
          { kind: "break_start", source: "web" },
          { "idempotency-key": "today-break" },
        )
      ).status,
    ).toBe(201);
    h.setTime(at("2026-04-02T13:30:00"));
    expect((await member.call("GET", query())).json).toMatchObject({ actualSeconds: 13 * H });
  });
  it("handles zero elapsed time and refuses to guess yesterday's missing clock-out", async () => {
    h.setTime(at("2026-04-02T09:00:00"));
    expect((await member.call("GET", query())).json).toMatchObject({ actualSeconds: 10 * H });
    h.setTime(at("2026-04-03T09:00:00"));
    expect((await member.call("GET", query())).json).toMatchObject({ code: "flex_forecast_incomplete_records" });
  });
  it("splits a night shift at calendar midnight and excludes only the statutory-holiday portion", async () => {
    expect(
      (
        await member.call(
          "POST",
          "/api/attendance/punches",
          { kind: "clock_out", source: "web" },
          { "idempotency-key": "thursday-end" },
        )
      ).status,
    ).toBe(201);
    h.setTime(at("2026-04-05T23:00:00"));
    expect(
      (
        await member.call(
          "POST",
          "/api/attendance/punches",
          { kind: "clock_in", source: "web" },
          { "idempotency-key": "sunday-start" },
        )
      ).status,
    ).toBe(201);
    h.setTime(at("2026-04-06T02:00:00"));
    expect(
      (
        await member.call(
          "POST",
          "/api/attendance/punches",
          { kind: "clock_out", source: "web" },
          { "idempotency-key": "monday-end" },
        )
      ).status,
    ).toBe(201);
    const result = await member.call("GET", query());
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    expect(result.json).toMatchObject({
      actualSeconds: 15 * H,
      days: expect.arrayContaining([
        expect.objectContaining({
          date: "2026-04-05",
          actualSeconds: 0,
          recordedSeconds: H,
          legalHoliday: true,
          editable: false,
        }),
        expect.objectContaining({
          date: "2026-04-06",
          actualSeconds: 2 * H,
          recordedSeconds: 2 * H,
          missingRecord: false,
        }),
      ]),
    });
  });
  it("rejects unsupported profiles, invalid scenarios and another employee's records", async () => {
    for (const flex of [
      { ...definition.flex, settlementMonths: 2 },
      { ...definition.flex, contractSeconds: 161 * H },
      { ...definition.flex, frameBasis: "scheduled_days" },
      { ...definition.flex, operationReview: undefined },
    ]) {
      expect(
        (
          await admin.call("POST", "/api/attendance/work-systems", {
            name: "対象外",
            effectiveFrom: "2026-04-01",
            definition: { ...definition, flex },
          })
        ).status,
      ).toBe(400);
    }
    for (const plans of [
      [{ date: "2026-04-01", seconds: H }],
      [{ date: "2026-04-05", seconds: H }],
      [{ date: "2026-04-02", seconds: 86401 }],
    ])
      expect((await member.call("POST", query(), { plans })).status).toBe(400);
    const other = String(
      (await admin.call("POST", "/api/employees", { employeeCode: "F002", name: "別社員", hireDate: "2026-04-01" }))
        .json!.id,
    );
    expect((await member.call("GET", query().replace(employeeId, other))).status).toBe(403);
  });
});
