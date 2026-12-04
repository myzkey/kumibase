import { d1Executor } from "@kumibase/db-sqlite/d1";
import { readMigrationStatements } from "@kumibase/db-sqlite/node";
import * as sqliteSchema from "@kumibase/db-sqlite/schema";
import { drizzle } from "drizzle-orm/d1";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";

import { seedConfigPath } from "../../scripts/local-seed/paths.ts";
import {
  SEED_ACCOUNTS,
  SEED_COMPANY,
  SEED_PASSWORD,
  SEED_URL,
  seedClient,
  seedLocalData,
  type SeedDispatch,
  type SeedProgress,
} from "../../scripts/local-seed/seed-data.ts";
import type { WorkerEnv } from "../worker-types.ts";
import { compose } from "./compose.ts";

describe("local D1 sample seeder", () => {
  let platform: Awaited<ReturnType<typeof getPlatformProxy<WorkerEnv>>>;
  let dispatch: SeedDispatch;
  let progress: SeedProgress;
  let saved: SeedProgress;
  beforeEach(async () => {
    platform = await getPlatformProxy<WorkerEnv>({
      configPath: seedConfigPath,
      persist: false,
      remoteBindings: false,
      envFiles: [],
    });
    const db = platform.env.DB;
    for (const sql of readMigrationStatements()) await db.prepare(sql).run();
    const tasks: Promise<unknown>[] = [];
    const app = await compose({
      executor: d1Executor(db),
      auth: { db: drizzle(db), provider: "sqlite", schema: sqliteSchema, transaction: false },
      baseUrl: SEED_URL,
      secret: platform.env.BETTER_AUTH_SECRET!,
      setupToken: platform.env.KUMIBASE_SETUP_TOKEN,
      personnelKey: platform.env.KUMIBASE_PERSONNEL_KEY,
      tenancy: "single",
      mail: { send: async () => {} },
      ipAddressHeaders: ["x-local-seed-client"],
      background: (task) => {
        tasks.push(task());
      },
      version: "test",
    });
    dispatch = async (request) => {
      const response = await app.http.fetch(request);
      while (tasks.length) await tasks.shift();
      return response;
    };
    progress = { invitations: {} };
    saved = structuredClone(progress);
  }, 30_000);
  afterEach(async () => platform?.dispose());

  const run = (send?: SeedDispatch) =>
    seedLocalData({
      dispatch: send ?? dispatch,
      setupToken: platform.env.KUMIBASE_SETUP_TOKEN!,
      progress,
      saveProgress: async () => {
        saved = structuredClone(progress);
      },
      today: "2026-12-04",
    });
  const count = async (table: "tenants" | "employees" | "memberships" | "audit_events") =>
    (await platform.env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())!.n;

  it("creates working admin, HR and employee accounts in D1; reruns preserve data and audit history", async () => {
    const first = await run();
    expect(first.company).toBe(SEED_COMPANY);
    expect(await count("tenants")).toBe(1);
    expect(await count("employees")).toBe(2);
    expect(await count("memberships")).toBe(3);
    const admin = seedClient(dispatch);
    await admin("POST", "/api/auth/sign-in/email", { email: SEED_ACCOUNTS[0].email, password: SEED_PASSWORD });
    await admin("PATCH", `/api/employees/${first.employeeId}`, { name: "利用者が変更した名前", expectedVersion: 1 });
    const audits = await count("audit_events");
    expect(await run()).toEqual(first);
    expect(await count("audit_events")).toBe(audits);
    expect(await count("employees")).toBe(2);
    const member = seedClient(dispatch);
    await member("POST", "/api/auth/sign-in/email", { email: SEED_ACCOUNTS[1].email, password: SEED_PASSWORD });
    const employees = await member<{ id: string; name: string }[]>("GET", "/api/employees");
    expect(employees).toMatchObject([{ id: first.employeeId, name: "利用者が変更した名前" }]);
    const response = await member<{ canPunch: boolean; issues: string[] }>(
      "GET",
      `/api/attendance/employees/${first.employeeId}/context`,
    );
    expect(response).toMatchObject({ canPunch: true, issues: [] });
    const hr = seedClient(dispatch);
    await hr("POST", "/api/auth/sign-in/email", { email: SEED_ACCOUNTS[2].email, password: SEED_PASSWORD });
    expect(await hr("GET", "/api/employees")).toHaveLength(2);
    expect(saved).toEqual({ invitations: {} });
  }, 30_000);

  it("resumes after partial employee configuration without duplicate employees or accounts", async () => {
    let interrupted = false;
    await expect(
      run(async (request) => {
        if (!interrupted && request.method === "PUT" && request.url.endsWith("/attendance-assignment")) {
          interrupted = true;
          return Response.json({ code: "internal_error" }, { status: 503 });
        }
        return dispatch(request);
      }),
    ).rejects.toThrow("503");
    expect(await count("employees")).toBe(1);
    await run();
    expect(await count("tenants")).toBe(1);
    expect(await count("employees")).toBe(2);
    expect(await count("memberships")).toBe(3);
  }, 30_000);

  it("recovers an invitation accepted before its checkpoint could be cleared", async () => {
    let interrupted = false;
    await expect(
      run(async (request) => {
        const response = await dispatch(request);
        if (!interrupted && request.url.endsWith("/api/invitations/accept") && response.ok) {
          interrupted = true;
          throw new Error("simulated process interruption");
        }
        return response;
      }),
    ).rejects.toThrow("simulated process interruption");
    expect(Object.keys(saved.invitations)).toEqual([SEED_ACCOUNTS[0].email]);
    progress = structuredClone(saved);
    await run();
    expect(await count("tenants")).toBe(1);
    expect(await count("memberships")).toBe(3);
    expect(saved).toEqual({ invitations: {} });
  }, 30_000);

  it("refuses an existing non-sample company without adding business data", async () => {
    const admin = seedClient(dispatch);
    const setup = await admin<{ invitationToken: string }>("POST", "/api/setup", {
      setupToken: platform.env.KUMIBASE_SETUP_TOKEN,
      tenantName: "既存の会社",
      adminEmail: SEED_ACCOUNTS[0].email,
    });
    await admin("POST", "/api/invitations/accept", {
      token: setup.invitationToken,
      name: "管理者",
      password: SEED_PASSWORD,
    });
    const audits = await count("audit_events");
    await expect(run()).rejects.toThrow("local_seed_company_mismatch");
    expect(await count("audit_events")).toBe(audits);
    expect(await count("employees")).toBe(0);
    expect(await count("memberships")).toBe(1);
  }, 30_000);

  it("preserves a manually revoked scope confirmation instead of re-enabling punches", async () => {
    const first = await run();
    const admin = seedClient(dispatch);
    await admin("POST", "/api/auth/sign-in/email", { email: SEED_ACCOUNTS[0].email, password: SEED_PASSWORD });
    await admin("POST", `/api/workplaces/${first.workplaceId}/supported-scope`, {
      conditions: {
        generalIndustry: true,
        ordinaryWorkers: true,
        noOtherEmployerHours: true,
        weeklyHoliday: true,
        hireDateLeave: true,
      },
      reference: "手動でサンプルの確認を撤回",
      revoke: true,
      idempotencyKey: "local-seed-manual-revocation",
    });
    const audits = await count("audit_events");
    await expect(run()).rejects.toThrow("local_seed_not_ready");
    expect(await count("audit_events")).toBe(audits);
    expect(await admin("GET", `/api/workplaces/${first.workplaceId}/supported-scope`)).toMatchObject({
      confirmed: false,
    });
  }, 30_000);
});
