import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PASSWORD, SETUP_TOKEN, client, harnesses, type Harness } from "./testing/http.ts";

describe.each(harnesses)("HTTP の API(%s)", (_name, make) => {
  let h: Harness;
  beforeAll(async () => {
    h = await make();
  }, 60_000);
  afterAll(async () => h?.close());

  let tenantId = "";
  let adminClient: ReturnType<typeof client>;

  it("初期登録 → 管理者の招待を受諾すると、ログインした状態になる", async () => {
    adminClient = client(h, "198.51.100.1");
    expect((await adminClient.call("GET", "/api/setup")).json).toEqual({ required: true });
    expect(
      (
        await adminClient.call("POST", "/api/setup", {
          setupToken: "wrong",
          tenantName: "株式会社テスト",
          adminEmail: "admin@example.com",
        })
      ).status,
    ).toBe(403);
    const setup = await adminClient.call("POST", "/api/setup", {
      setupToken: SETUP_TOKEN,
      tenantName: "株式会社テスト",
      adminEmail: "admin@example.com",
    });
    expect(setup.status).toBe(201);
    const accepted = await adminClient.call("POST", "/api/invitations/accept", {
      token: setup.json!.invitationToken,
      name: "管理者",
      password: PASSWORD,
    });
    expect(accepted.status).toBe(201);
    tenantId = String(accepted.json!.tenantId);
    adminClient.setTenant(tenantId);
    // 所属一覧は会社の選択に依存しない。古い/不正な選択値からも所属を読み直せる。
    adminClient.setTenant("invalid-previous-selection");
    const me = await adminClient.call("GET", "/api/me");
    adminClient.setTenant(tenantId);
    expect(me.json).toMatchObject({
      user: { email: "admin@example.com" },
      memberships: [{ tenantId, tenantName: "株式会社テスト", roles: ["admin"] }],
    });
    expect((await adminClient.call("GET", "/api/setup")).json).toEqual({ required: false });
  });

  it("従業員の登録・一覧・変更。古い版での変更は 409", async () => {
    const created = await adminClient.call("POST", "/api/employees", {
      employeeCode: "0001",
      name: "山田 太郎",
      nameKana: "ヤマダ タロウ",
      hireDate: "2026-04-01",
    });
    expect(created.status).toBe(201);
    const id = String(created.json!.id);
    expect((await adminClient.call("GET", "/api/employees")).json).toHaveLength(1);
    expect(
      (await adminClient.call("PATCH", `/api/employees/${id}`, { name: "山田 花子", expectedVersion: 1 })).json,
    ).toMatchObject({ name: "山田 花子", version: 2 });
    expect(
      (await adminClient.call("PATCH", `/api/employees/${id}`, { name: "上書き", expectedVersion: 1 })).json,
    ).toMatchObject({ code: "stale_version" });
    expect(
      (await adminClient.call("POST", "/api/employees", { employeeCode: "0001", name: "重複", hireDate: "2026-04-01" }))
        .status,
    ).toBe(409);
  });

  it("入力の不正は 400 で、コードを返す", async () => {
    expect(
      (await adminClient.call("POST", "/api/employees", { employeeCode: "0002", name: "x", hireDate: "2026-02-30" }))
        .json,
    ).toMatchObject({ code: "invalid_date" });
    expect(
      (
        await adminClient.call("POST", "/api/invitations", {
          email: "not-an-email",
          kind: "employee",
          roles: ["member"],
        })
      ).json,
    ).toMatchObject({ code: "invalid_email" });
    expect((await adminClient.call("POST", "/api/employees", "[]")).status).toBe(400);
    // 上限を超える文字数は値オブジェクトで拒否する
    expect(
      (
        await adminClient.call("POST", "/api/employees", {
          employeeCode: "0002",
          name: "x".repeat(101),
          hireDate: "2026-04-01",
        })
      ).json,
    ).toMatchObject({ code: "name_too_long" });
    // 巨大な本文は、検証の前に 413 で止める
    const huge = await adminClient.call("POST", "/api/employees", {
      employeeCode: "0002",
      name: "x".repeat(70_000),
      hireDate: "2026-04-01",
    });
    expect(huge.status).toBe(413);
    expect(huge.json).toMatchObject({ code: "payload_too_large" });
  });

  it("招待した従業員は、本人の従業員だけを見られ、登録はできない", async () => {
    const [employee] = (await adminClient.call("GET", "/api/employees")).json as unknown as { id: string }[];
    const issued = await adminClient.call("POST", "/api/invitations", {
      email: "member@example.com",
      kind: "employee",
      roles: ["member"],
      employeeId: employee!.id,
    });
    expect(issued.status).toBe(201);
    expect(h.mails.at(-1)?.to).toBe("member@example.com");
    const token = String(issued.json!.url).split("/invite/")[1];
    const member = client(h, "198.51.100.2");
    expect(
      (await member.call("POST", "/api/invitations/accept", { token, name: "山田 花子", password: PASSWORD })).status,
    ).toBe(201);
    member.setTenant(tenantId);
    expect(((await member.call("GET", "/api/employees")).json as unknown as { id: string }[]).map((e) => e.id)).toEqual(
      [employee!.id],
    );
    expect(
      (await member.call("POST", "/api/employees", { employeeCode: "9", name: "x", hireDate: "2026-04-01" })).status,
    ).toBe(403);
    expect((await member.call("GET", "/api/audit/verification")).status).toBe(403);
  });

  it("ログインしていなければ 401、公開サインアップは 403、他サイトからの変更は 403", async () => {
    const anonymous = client(h, "198.51.100.3");
    expect((await anonymous.call("GET", "/api/employees")).status).toBe(401);
    expect(
      (
        await anonymous.call("POST", "/api/auth/sign-up/email", {
          email: "x@example.com",
          password: PASSWORD,
          name: "x",
        })
      ).status,
    ).toBe(403);
    const evil = await adminClient.call(
      "POST",
      "/api/employees",
      { employeeCode: "0003", name: "x", hireDate: "2026-04-01" },
      { origin: "https://evil.example" },
    );
    expect(evil.status).toBe(403);
  });

  it("監査ログは書き込みのたびに封印され、チェーンを検証できる", async () => {
    await h.settle();
    const v = await adminClient.call("GET", "/api/audit/verification");
    expect(v.json).toMatchObject({ ok: true, unsealed: 0 });
    expect(Number(v.json!.sealed)).toBeGreaterThan(5);
  });

  it("接続先の発見のエンドポイントは認証なしで読める", async () => {
    expect((await client(h, "198.51.100.4").call("GET", "/.well-known/kumibase")).json).toMatchObject({
      product: "kumibase",
      api: { versions: ["v1"] },
    });
  });
  it("勤怠の設定API → 本人の打刻 → 日次・月次集計と暗号化された台帳を扱える", async () => {
    const employee = (
      await adminClient.call("POST", "/api/employees", {
        employeeCode: "ATT1",
        name: "勤怠担当",
        hireDate: "2026-04-01",
      })
    ).json!;
    const unconfigured = await adminClient.call("GET", `/api/attendance/employees/${String(employee.id)}/context`);
    expect(unconfigured.status).toBe(200);
    expect(unconfigured.json).toMatchObject({ canPunch: false, issues: ["employment", "assignment"], workplaces: [] });
    const w = await adminClient.call("POST", "/api/workplaces", {
      name: "本社",
      specialMeasure: false,
      timeZone: "Asia/Tokyo",
    });
    expect(w.status).toBe(201);
    const workplaceId = String(w.json!.id),
      employeeId = String(employee.id);
    const sys = await adminClient.call("POST", "/api/attendance/work-systems", {
      name: "9-18",
      effectiveFrom: "2026-04-01",
      definition: { kind: "fixed", schedule: { start: 32400, end: 64800, breakSeconds: 3600 } },
    });
    expect(sys.status).toBe(201);
    expect(
      (
        await adminClient.call("PUT", `/api/employees/${employeeId}/employment`, {
          effectiveFrom: "2026-04-01",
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
        await adminClient.call("PUT", `/api/workplaces/${workplaceId}/work-rule`, {
          effectiveFrom: "2026-04-01",
          weekStart: 1,
          closingDay: 0,
          autoDeductBreak: false,
          legalHoliday: { kind: "weekday", day: 0 },
          expectedVersion: null,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await adminClient.call("PUT", `/api/workplaces/${workplaceId}/holiday-calendar`, {
          effectiveFrom: "2026-04-01",
          weekdays: [0, 6],
          includeNationalHolidays: true,
          expectedVersion: null,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await adminClient.call("PUT", `/api/employees/${employeeId}/attendance-assignment`, {
          effectiveFrom: "2026-04-01",
          workSystemId: sys.json!.id,
          leaveGrantClass: "full",
          leaveGrantMethod: "hire_date",
          weeklyWorkdays: 5,
          expectedVersion: null,
        })
      ).status,
    ).toBe(200);
    const issued = await adminClient.call("POST", "/api/invitations", {
      email: "attendance@example.com",
      kind: "employee",
      roles: ["member"],
      employeeId,
    });
    const member = client(h, "198.51.100.7");
    expect(
      (
        await member.call("POST", "/api/invitations/accept", {
          token: String(issued.json!.url).split("/invite/")[1],
          name: "勤怠担当",
          password: PASSWORD,
        })
      ).status,
    ).toBe(201);
    member.setTenant(tenantId);
    expect((await member.call("GET", "/api/attendance/clock")).json).toEqual({ now: Date.UTC(2026, 3, 1) / 1000 });
    expect((await member.call("GET", `/api/attendance/employees/${employeeId}/context`)).json).toMatchObject({
      canPunch: false,
      issues: expect.arrayContaining(["supported_scope"]),
    });
    expect(
      (
        await member.call(
          "POST",
          "/api/attendance/punches",
          { kind: "clock_in" },
          { "idempotency-key": "before-scope-confirmation" },
        )
      ).json,
    ).toMatchObject({ code: "supported_scope_confirmation_required" });
    const scopeConditions = {
      generalIndustry: true,
      ordinaryWorkers: true,
      noOtherEmployerHours: true,
      weeklyHoliday: true,
      hireDateLeave: true,
    };
    expect(
      (
        await adminClient.call("POST", `/api/workplaces/${workplaceId}/supported-scope`, {
          conditions: scopeConditions,
          reference: "就業規則・業種・全対象者の雇用状況確認",
          idempotencyKey: "http-scope-confirmation",
        })
      ).status,
    ).toBe(200);
    const context = await member.call("GET", `/api/attendance/employees/${employeeId}/context`);
    expect(context.status).toBe(200);
    expect(context.json).toMatchObject({
      employeeId,
      canPunch: true,
      issues: [],
      currentWorkplaceId: workplaceId,
      workplaces: [
        {
          id: workplaceId,
          name: "本社",
          timeZone: "Asia/Tokyo",
          today: "2026-04-01",
          defaultMonth: "2026-04",
          closingDay: 0,
        },
      ],
      systems: [{ id: sys.json!.id, name: "9-18" }],
    });
    expect(
      (await member.call("GET", `/api/employees/${employeeId}/shifts?from=2026-04-01&to=2026-04-30`)).json,
    ).toEqual([]);
    for (const suffix of ["context"])
      expect((await member.call("GET", `/api/attendance/employees/${crypto.randomUUID()}/${suffix}`)).status).toBe(403);
    expect(
      (await member.call("GET", `/api/employees/${crypto.randomUUID()}/shifts?from=2026-04-01&to=2026-04-30`)).status,
    ).toBe(403);
    expect(
      (await member.call("GET", `/api/employees/${employeeId}/shifts?from=2026-04-01&to=2028-04-30`)).json,
    ).toMatchObject({ code: "invalid_calendar_range" });
    const key = "http-punch-in";
    const first = await member.call(
      "POST",
      "/api/attendance/punches",
      { kind: "clock_in" },
      { "idempotency-key": key },
    );
    expect(first.status).toBe(201);
    expect(first.json!.employeeId).toBe(employeeId);
    expect(
      (await member.call("POST", "/api/attendance/punches", { kind: "clock_in" }, { "idempotency-key": key })).json,
    ).toEqual(first.json);
    expect(
      (await member.call("POST", "/api/attendance/punches", { kind: "clock_out" }, { "idempotency-key": key })).status,
    ).toBe(409);
    expect((await member.call("POST", "/api/attendance/punches", { kind: "clock_in" })).status).toBe(400);
    h.setTime(Date.UTC(2026, 3, 1, 9, 0, 0) / 1000);
    expect(
      (
        await member.call(
          "POST",
          "/api/attendance/punches",
          { kind: "clock_out" },
          { "idempotency-key": "http-punch-out" },
        )
      ).status,
    ).toBe(201);
    const monthly = await member.call(
      "GET",
      `/api/attendance/employees/${employeeId}/monthly?workplaceId=${workplaceId}&month=2026-04`,
    );
    expect(monthly.status).toBe(200);
    // 打刻のない休憩を作らず、09〜18時の実働9時間を保持する。
    expect(monthly.json!.totals).toMatchObject({ workedSeconds: 32400, overtimeSeconds: 3600 });
    const daily = await member.call(
      "GET",
      `/api/attendance/employees/${employeeId}/daily?workplaceId=${workplaceId}&date=2026-04-01`,
    );
    expect(daily.status).toBe(200);
    expect(daily.json!.day).toMatchObject({ workedSeconds: 32400, deductedBreakSeconds: 0 });
    expect(daily.json!.warnings).toContainEqual(expect.objectContaining({ code: "insufficient_break" }));
    const personal = {
      birthDate: "1990-01-01",
      gender: "female",
      address: "東京都",
      retireReason: null,
      expectedVersion: null,
    };
    expect((await adminClient.call("PUT", `/api/employees/${employeeId}/personnel`, personal)).status).toBe(200);
    expect((await adminClient.call("GET", `/api/employees/${employeeId}/personnel`)).json).toMatchObject({
      birthDate: "1990-01-01",
      address: "東京都",
      version: 1,
    });
    expect((await member.call("GET", `/api/employees/${employeeId}/personnel`)).status).toBe(403);
    expect((await member.call("GET", "/api/organization")).status).toBe(403);
    expect(
      (
        await member.call(
          "GET",
          `/api/attendance/employees/${crypto.randomUUID()}/daily?workplaceId=${workplaceId}&date=2026-04-01`,
        )
      ).status,
    ).toBe(403);
    expect((await adminClient.call("PUT", `/api/employees/${employeeId}/personnel`, personal)).status).toBe(409);
    expect(
      (
        await adminClient.call("POST", "/api/workplaces", {
          name: "失敗",
          specialMeasure: "false",
          timeZone: "Asia/Tokyo",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await adminClient.call(
          "PUT",
          `/api/employees/${employeeId}/personnel`,
          { ...personal, expectedVersion: 1 },
          { origin: "https://evil.example" },
        )
      ).status,
    ).toBe(403);
    await h.settle();
    expect((await adminClient.call("GET", "/api/audit/verification")).json).toMatchObject({ ok: true, unsealed: 0 });
  });
});
