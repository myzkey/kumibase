import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { routes } from "../api/contracts.ts";
import { PASSWORD, SETUP_TOKEN, client, harnesses, type Harness } from "./testing/http.ts";

const conditions = {
  generalIndustry: true,
  ordinaryWorkers: true,
  noOtherEmployerHours: true,
  weeklyHoliday: true,
  hireDateLeave: true,
};
const at = (time: string) => Date.parse(`2026-03-31T${time}+09:00`) / 1000;

describe.each(harnesses)("業務APIの独立した結合試験(%s)", (_name, make) => {
  let h: Harness;
  let admin: ReturnType<typeof client>;
  let tenantId: string;
  beforeEach(async () => {
    h = await make();
    admin = client(h, "198.51.100.20");
    const setup = await admin.call("POST", "/api/setup", {
      setupToken: SETUP_TOKEN,
      tenantName: "独立API試験会社",
      adminEmail: "admin@example.test",
    });
    if (setup.status !== 201) throw new Error(`bootstrap failed: ${JSON.stringify(setup)}`);
    const accepted = await admin.call("POST", "/api/invitations/accept", {
      token: setup.json!.invitationToken,
      name: "承認担当",
      password: PASSWORD,
    });
    if (accepted.status !== 201) throw new Error(`invitation failed: ${JSON.stringify(accepted)}`);
    tenantId = String(accepted.json!.tenantId);
    admin.setTenant(tenantId);
  }, 60_000);
  afterEach(async () => {
    await h?.settle();
    await h?.close();
  });

  async function configured() {
    const employee = await admin.call("POST", "/api/employees", {
      employeeCode: "API-001",
      name: "対象従業員",
      hireDate: "2026-03-31",
    });
    expect(employee.status).toBe(201);
    const employeeId = String(employee.json!.id);
    const otherEmployee = await admin.call("POST", "/api/employees", {
      employeeCode: "API-002",
      name: "別の従業員",
      hireDate: "2026-04-01",
    });
    expect(otherEmployee.status).toBe(201);
    const otherEmployeeId = String(otherEmployee.json!.id);
    const workplace = await admin.call("POST", "/api/workplaces", {
      name: "本社",
      specialMeasure: false,
      timeZone: "Asia/Tokyo",
    });
    expect(workplace.status).toBe(201);
    const workplaceId = String(workplace.json!.id);
    const system = await admin.call("POST", "/api/attendance/work-systems", {
      name: "固定8時間",
      effectiveFrom: "2026-03-01",
      definition: { kind: "fixed", schedule: { start: 32400, end: 64800, breakSeconds: 3600 } },
    });
    expect(system.status).toBe(201);
    for (const [path, data] of [
      [
        `/api/employees/${employeeId}/employment`,
        {
          effectiveFrom: "2026-03-31",
          workplaceId,
          departmentId: null,
          jobTitle: null,
          employmentType: "regular",
          expectedVersion: null,
        },
      ],
      [
        `/api/workplaces/${workplaceId}/work-rule`,
        {
          effectiveFrom: "2026-03-01",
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
          effectiveFrom: "2026-03-01",
          weekdays: [0, 6],
          includeNationalHolidays: false,
          expectedVersion: null,
        },
      ],
      [
        `/api/employees/${employeeId}/attendance-assignment`,
        {
          effectiveFrom: "2026-03-31",
          workSystemId: system.json!.id,
          leaveGrantClass: "full",
          leaveGrantMethod: "hire_date",
          weeklyWorkdays: 5,
          expectedVersion: null,
        },
      ],
    ] as const) {
      const result = await admin.call("PUT", path, data);
      expect(result.status, `${path}: ${JSON.stringify(result.json)}`).toBe(200);
    }
    expect(
      (
        await admin.call("POST", `/api/workplaces/${workplaceId}/supported-scope`, {
          conditions,
          reference: "就業規則と対象者全員の適用条件を担当者が確認",
          idempotencyKey: "scope-confirmation",
        })
      ).status,
    ).toBe(200);
    const invitation = await admin.call("POST", "/api/invitations", {
      email: "member@example.test",
      kind: "employee",
      roles: ["member"],
      employeeId,
    });
    expect(invitation.status).toBe(201);
    const member = client(h, "198.51.100.21");
    expect(
      (
        await member.call("POST", "/api/invitations/accept", {
          token: String(invitation.json!.url).split("/invite/")[1],
          name: "本人",
          password: PASSWORD,
        })
      ).status,
    ).toBe(201);
    member.setTenant(tenantId);
    return { employeeId, otherEmployeeId, workplaceId, member, period: { workplaceId, month: "2026-03" } };
  }

  it("公開契約上の全保護ルートで未認証を拒否し、すべての変更ルートで他Originを拒否する", async () => {
    const anonymous = client(h, "198.51.100.22");
    const before = await admin.call("GET", "/api/audit/events");
    const protectedRoutes = Object.values(routes).filter((route) => "security" in route && route.security?.length);
    expect(protectedRoutes.length).toBeGreaterThan(50);
    for (const route of protectedRoutes) {
      const path = route.path.replace(/\{[^}]+\}/g, "00000000-0000-4000-8000-000000000001");
      const method = route.method.toUpperCase();
      const input = method === "GET" ? undefined : {};
      const unauthenticated = await anonymous.call(method, path, input);
      expect(unauthenticated.status, `${method} ${path}`).toBe(401);
    }
    for (const route of protectedRoutes.filter((r) => !["get", "head", "options"].includes(r.method))) {
      const path = route.path.replace(/\{[^}]+\}/g, "00000000-0000-4000-8000-000000000001");
      const foreign = await admin.call(route.method.toUpperCase(), path, {}, { origin: "https://outside.example" });
      expect(foreign.status, `${route.method} ${path}`).toBe(403);
      expect(foreign.json).toMatchObject({ code: "forbidden_origin" });
    }
    expect((await admin.call("GET", "/api/audit/events")).json!.items).toEqual(before.json!.items);
    expect((await admin.call("GET", "/api/employees")).json).toEqual([]);
  });

  it("本人の設定資料閲覧を拒否しても、本人用contextと打刻は利用できる", async () => {
    const { employeeId, workplaceId, member } = await configured();
    expect((await member.call("GET", `/api/workplaces/${workplaceId}/supported-scope`)).status).toBe(403);
    expect((await admin.call("GET", `/api/workplaces/${workplaceId}/supported-scope`)).json).toMatchObject({
      confirmed: true,
    });
    expect((await member.call("GET", `/api/attendance/employees/${employeeId}/context`)).json).toMatchObject({
      canPunch: true,
      issues: [],
    });
    expect(
      (
        await member.call(
          "POST",
          "/api/attendance/punches",
          { kind: "clock_in" },
          {
            "idempotency-key": "authorized-self-punch",
          },
        )
      ).status,
    ).toBe(201);
  });

  it("本人申請→別担当承認→締め→CSV旧版再現→解除を実APIで検証し、権限違反は変更を残さない", async () => {
    const { employeeId, otherEmployeeId, workplaceId, member, period } = await configured();
    const proposal = {
      employeeId,
      date: "2026-03-31",
      type: "punch_correction",
      reason: "独立勤務表との照合による打刻漏れ補完",
      idempotencyKey: "four-punches",
      corrections: [
        { target: null, kind: "clock_in", at: at("09:00:00") },
        { target: null, kind: "break_start", at: at("12:00:00") },
        { target: null, kind: "break_end", at: at("13:00:00") },
        { target: null, kind: "clock_out", at: at("18:00:00") },
      ],
    };
    const submitted = await member.call("POST", "/api/attendance/requests", proposal);
    expect(submitted.status).toBe(200);
    const requestId = String(submitted.json!.id);
    expect((await member.call("POST", "/api/attendance/requests", proposal)).json).toEqual(submitted.json);
    const decision = { expectedVersion: submitted.json!.version, decision: "approve", comment: "勤務資料を確認" };
    expect((await member.call("POST", `/api/attendance/requests/${requestId}/decision`, decision)).status).toBe(403);
    expect((await admin.call("POST", "/api/attendance/closing/close", period)).status).toBe(409);
    const approved = await admin.call("POST", `/api/attendance/requests/${requestId}/decision`, decision);
    expect(approved.status, JSON.stringify(approved.json)).toBe(200);
    expect((await admin.call("POST", `/api/attendance/requests/${requestId}/decision`, decision)).status).toBe(409);
    const query = new URLSearchParams(period).toString();
    const monthly = await member.call("GET", `/api/attendance/employees/${employeeId}/monthly?${query}`);
    expect(monthly.status).toBe(200);
    // 独立勤務表: 09〜18の9hから実休憩12〜13の1hを控除。実働8h、時間外0。
    expect(monthly.json!.totals).toMatchObject({ workedSeconds: 28800, overtimeSeconds: 0, lateNightSeconds: 0 });
    const comparisons = await member.call("GET", `/api/attendance/requests/${requestId}/comparison`);
    expect(comparisons.status).toBe(200);
    for (const [path, data] of [
      ["/api/attendance/closing/close", period],
      ["/api/attendance/closing/reopen", { ...period, reason: "本人による解除の試行", expectedVersion: 1 }],
      [
        `/api/attendance/employees/${employeeId}/absences`,
        {
          start: "2026-03-31",
          end: "2026-03-31",
          kind: "special",
          paid: false,
          companyDeemsAttendance: false,
          reference: "権限のない記録",
          unit: "day",
          secondsPerDay: null,
        },
      ],
      [
        "/api/attendance/agreements",
        {
          workplaceId,
          periodStart: "2026-03-01",
          generalMonthly: 162000,
          generalAnnual: 1296000,
          special: null,
          filedOn: "2026-03-01",
        },
      ],
    ] as const) {
      const denied = await member.call("POST", path, data);
      expect(denied.status, `${path}: ${JSON.stringify(denied.json)}`).toBe(403);
    }
    for (const suffix of [
      "leave?asOf=2026-03-31",
      `monthly?${query}`,
      `daily?workplaceId=${workplaceId}&date=2026-03-31`,
    ]) {
      expect((await member.call("GET", `/api/attendance/employees/${otherEmployeeId}/${suffix}`)).status).toBe(403);
    }
    const closed = await admin.call("POST", "/api/attendance/closing/close", period);
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    expect(closed.json).toMatchObject({ isClosed: true, closingSeq: 1, employees: 1 });
    expect((await member.call("GET", `/api/attendance/exports/payroll?${query}`)).status).toBe(403);
    const exported = await admin.call("GET", `/api/attendance/exports/payroll?${query}`);
    expect(exported.status).toBe(200);
    expect(exported.json!.unit).toBe("seconds");
    expect(String(exported.json!.content)).toContain("28800");
    const state = await admin.call("GET", `/api/attendance/closing?${query}`);
    expect(
      (
        await admin.call("POST", "/api/attendance/closing/reopen", {
          ...period,
          expectedVersion: state.json!.version,
          reason: "勤務資料を再確認するため",
        })
      ).status,
    ).toBe(200);
    expect((await admin.call("GET", `/api/attendance/exports/payroll?${query}&closingSeq=1`)).json).toEqual(
      exported.json,
    );
    member.setTenant(crypto.randomUUID());
    // 所属のない会社は、その存在を開示せず404に統一する契約。
    const hiddenTenant = await member.call("GET", `/api/attendance/requests?employeeId=${employeeId}`);
    expect(hiddenTenant.status).toBe(404);
    expect(hiddenTenant.json).toMatchObject({ code: "not_found" });
    member.setTenant(tenantId);
    await h.settle();
    expect((await admin.call("GET", "/api/audit/verification")).json).toMatchObject({ ok: true, unsealed: 0 });
  });
});
