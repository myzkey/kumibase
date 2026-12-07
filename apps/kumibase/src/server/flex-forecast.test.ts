import { eachDate } from "@kumibase/datetime";
import { TenantId, Timestamp } from "@kumibase/platform-domain";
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
  async function prepare() {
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
          hireDate: "2026-04-01",
        })
      ).json!.id,
    );
    workplaceId = String(
      (await admin.call("POST", "/api/workplaces", { name: "本社", timeZone: "Asia/Tokyo", specialMeasure: false }))
        .json!.id,
    );
    const system = await admin.call("POST", "/api/attendance/work-systems", {
      name: "1か月フレックス",
      effectiveFrom: "2026-04-01",
      definition,
    });
    expect(system.status, JSON.stringify(system.json)).toBe(201);
    for (const [path, data] of [
      [
        `/api/workplaces/${workplaceId}/work-rule`,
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
        `/api/workplaces/${workplaceId}/holiday-calendar`,
        { effectiveFrom: "2026-04-01", weekdays: [0, 6], includeNationalHolidays: false, expectedVersion: null },
      ],
      [
        `/api/employees/${employeeId}/employment`,
        {
          effectiveFrom: "2026-04-01",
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
          effectiveFrom: "2026-04-01",
          workSystemId: system.json!.id,
          weeklyWorkdays: 5,
          leaveGrantClass: "full",
          leaveGrantMethod: "hire_date",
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
  beforeEach(prepare, 60_000);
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
