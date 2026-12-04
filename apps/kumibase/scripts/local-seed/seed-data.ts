import type { z } from "zod";

import type * as schemas from "../../src/api/schemas.ts";

export const SEED_URL = "http://127.0.0.1:18793";
export const SEED_COMPANY = "株式会社くみベース（ローカルサンプル）";
export const SEED_PASSWORD = "kumibase-local-demo-123456";
export const SEED_ACCOUNTS = [
  { email: "admin@kumibase.test", name: "管理者 花子", role: "admin" },
  { email: "employee@kumibase.test", name: "山田 太郎", role: "member", code: "SEED-001" },
  { email: "hr@kumibase.test", name: "労務 次郎", role: "hr", code: "SEED-002" },
] as const;

export type SeedProgress = { invitations: Record<string, string> };
export type SeedDispatch = (request: Request) => Promise<Response>;
type Me = z.infer<typeof schemas.me>;
type Organization = z.infer<typeof schemas.organization>;
type Employee = z.infer<typeof schemas.employee>;
type WorkSystem = z.infer<typeof schemas.system>;
type Settings = z.infer<typeof schemas.workplaceSettings>;
type Employment = z.infer<typeof schemas.employment>;
type Assignment = z.infer<typeof schemas.assignment>;

class SeedApiError extends Error {
  constructor(
    method: string,
    path: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(`local_seed_api: ${method} ${path} (${status}, ${code})`);
  }
}

export function seedClient(dispatch: SeedDispatch, ip = "127.0.0.1") {
  const cookies = new Map<string, string>();
  return async function call<T>(method: string, path: string, data?: unknown): Promise<T> {
    const response = await dispatch(
      new Request(SEED_URL + path, {
        method,
        headers: {
          origin: SEED_URL,
          "x-local-seed-client": ip,
          "content-type": "application/json",
          cookie: [...cookies.values()].join("; "),
        },
        ...(data === undefined ? {} : { body: JSON.stringify(data) }),
      }),
    );
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(";")[0] ?? "";
      if (!pair.includes("=")) continue;
      cookies.set(pair.slice(0, pair.indexOf("=")), pair);
    }
    const body: unknown = await response.json();
    if (!response.ok) {
      const code = body && typeof body === "object" && "code" in body ? String(body.code) : "unknown";
      throw new SeedApiError(method, path, response.status, code);
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The application validates response schemas.
    return body as T;
  };
}

export async function seedLocalData(options: {
  dispatch: SeedDispatch;
  setupToken: string;
  progress: SeedProgress;
  saveProgress: () => Promise<void>;
  today: string;
}) {
  const { dispatch, setupToken, progress, saveProgress, today } = options;
  const admin = seedClient(dispatch, "127.0.0.2");
  const [owner] = SEED_ACCOUNTS;
  const accept = async (call: ReturnType<typeof seedClient>, account: { email: string; name: string }) => {
    const token = progress.invitations[account.email];
    if (!token) throw new Error("local_seed_invitation_missing");
    try {
      // An accepted invitation may still be checkpointed if the process stopped
      // before saving progress. Signing in recovers that case without new users.
      await call("POST", "/api/auth/sign-in/email", { email: account.email, password: SEED_PASSWORD });
    } catch (error) {
      if (!(error instanceof SeedApiError) || error.status !== 401) throw error;
      await call("POST", "/api/invitations/accept", { token, name: account.name, password: SEED_PASSWORD });
    }
    delete progress.invitations[account.email];
    await saveProgress();
  };
  const { required } = await admin<{ required: boolean }>("GET", "/api/setup");
  if (required) {
    const created = await admin<{ invitationToken: string }>("POST", "/api/setup", {
      setupToken,
      tenantName: SEED_COMPANY,
      adminEmail: owner.email,
    });
    progress.invitations[owner.email] = created.invitationToken;
    await saveProgress();
  }
  // Recover the bootstrap invitation if a previous run stopped before acceptance.
  if (progress.invitations[owner.email]) await accept(admin, owner);
  else await admin("POST", "/api/auth/sign-in/email", { email: owner.email, password: SEED_PASSWORD });
  const me = await admin<Me>("GET", "/api/me");
  if (me.memberships.length !== 1 || me.memberships[0]?.tenantName !== SEED_COMPANY)
    throw new Error("local_seed_company_mismatch: サンプル以外の会社には投入しません。");

  const org = await admin<Organization>("GET", "/api/organization");
  const workplace =
    org.workplaces.find((w) => w.name === "サンプル東京本社") ??
    (await admin<{ id: string }>("POST", "/api/workplaces", {
      name: "サンプル東京本社",
      specialMeasure: false,
      timeZone: "Asia/Tokyo",
    }));
  const department =
    org.departments.find((d) => d.name === "サンプル管理部") ??
    (await admin<{ id: string }>("POST", "/api/departments", { name: "サンプル管理部", parentId: null }));
  const systems = await admin<WorkSystem[]>("GET", "/api/attendance/work-systems");
  let system = systems.find((s) => s.name === "サンプル固定勤務 9:00–18:00");
  if (!system) {
    // A fixed historical origin keeps reruns stable across month boundaries.
    system = await admin<WorkSystem>("POST", "/api/attendance/work-systems", {
      name: "サンプル固定勤務 9:00–18:00",
      effectiveFrom: "2026-01-01",
      definition: { kind: "fixed", schedule: { start: 32400, end: 64800, breakSeconds: 3600 } },
    });
  }
  const settings = await admin<Settings>("GET", `/api/workplaces/${workplace.id}/attendance-settings`);
  if (!settings.workRule)
    await admin("PUT", `/api/workplaces/${workplace.id}/work-rule`, {
      effectiveFrom: "2026-01-01",
      weekStart: 1,
      closingDay: 0,
      autoDeductBreak: false,
      legalHoliday: { kind: "weekday", day: 0 },
      expectedVersion: null,
    });
  if (!settings.holidayCalendar)
    await admin("PUT", `/api/workplaces/${workplace.id}/holiday-calendar`, {
      effectiveFrom: "2026-01-01",
      weekdays: [0, 6],
      includeNationalHolidays: true,
      expectedVersion: null,
    });
  const scope = await admin<{ confirmed: boolean; reference: string | null }>(
    "GET",
    `/api/workplaces/${workplace.id}/supported-scope`,
  );
  if (!scope.confirmed && !scope.reference)
    await admin("POST", `/api/workplaces/${workplace.id}/supported-scope`, {
      conditions: {
        generalIndustry: true,
        ordinaryWorkers: true,
        noOtherEmployerHours: true,
        weeklyHoliday: true,
        hireDateLeave: true,
      },
      reference: "架空のローカルサンプル用設定。実在する会社・従業員の適用確認ではありません。",
      idempotencyKey: "local-seed-scope-v1",
    });
  const employees = await admin<Employee[]>("GET", "/api/employees");
  const members = await admin<{ email: string | null; employeeId: string | null }[]>("GET", "/api/members");
  for (const account of SEED_ACCOUNTS.slice(1)) {
    if (!("code" in account)) continue;
    const employee =
      employees.find((e) => e.employeeCode === account.code) ??
      (await admin<Employee>("POST", "/api/employees", {
        employeeCode: account.code,
        name: account.name,
        hireDate: "2026-01-01",
      }));
    const employment = await admin<Employment>("GET", `/api/employees/${employee.id}/employment`);
    if (!employment)
      await admin("PUT", `/api/employees/${employee.id}/employment`, {
        effectiveFrom: employee.hireDate,
        workplaceId: workplace.id,
        departmentId: department.id,
        jobTitle: null,
        employmentType: "regular",
        expectedVersion: null,
      });
    const assignment = await admin<Assignment>("GET", `/api/employees/${employee.id}/attendance-assignment`);
    if (!assignment)
      await admin("PUT", `/api/employees/${employee.id}/attendance-assignment`, {
        effectiveFrom: employee.hireDate,
        workSystemId: system.id,
        leaveGrantClass: "full",
        leaveGrantMethod: "hire_date",
        weeklyWorkdays: 5,
        expectedVersion: null,
      });
    const member = members.find((m) => m.email === account.email);
    if (member && member.employeeId !== employee.id) throw new Error("local_seed_employee_link_mismatch");
    if (!member) {
      if (!progress.invitations[account.email]) {
        const invitation = await admin<{ url: string }>("POST", "/api/invitations", {
          email: account.email,
          kind: "employee",
          roles: [account.role],
          employeeId: employee.id,
        });
        progress.invitations[account.email] = new URL(invitation.url).pathname.split("/invite/")[1]!;
        await saveProgress();
      }
      await accept(seedClient(dispatch, account.role === "member" ? "127.0.0.3" : "127.0.0.4"), account);
    }
  }
  // Inspect the same effective settings and authorization used by the punch screen.
  const member = seedClient(dispatch, "127.0.0.3");
  await member("POST", "/api/auth/sign-in/email", { email: SEED_ACCOUNTS[1].email, password: SEED_PASSWORD });
  const employee = (await member<Employee[]>("GET", "/api/employees"))[0];
  if (!employee) throw new Error("local_seed_employee_missing");
  const context = await member<{ canPunch: boolean; issues: string[] }>(
    "GET",
    `/api/attendance/employees/${employee.id}/context`,
  );
  if (!context.canPunch) throw new Error(`local_seed_not_ready: ${context.issues.join(",")}`);
  return { company: SEED_COMPANY, workplaceId: workplace.id, employeeId: employee.id, asOf: today };
}
