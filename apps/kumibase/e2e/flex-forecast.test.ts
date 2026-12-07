import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { AxeBuilder } from "@axe-core/playwright";
import { addDays, eachDate, weekday } from "@kumibase/datetime";

import type { FlexForecast, FlexForecastSummary } from "../src/client/shared/api/generated/models.ts";
import { duration } from "../src/client/shared/lib/format/format.ts";
import { createCompany, firstOfMonth } from "./attendance-setup.ts";
import { test, expect, PASSWORD } from "./fixtures.ts";

test("1か月フレックスを設定し、本人の打刻・数値見込み・予定試算を日英とモバイルで使える", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const first = firstOfMonth();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await createCompany(page);
  await page.getByRole("link", { name: "設定", exact: true }).click();
  const workplace = page.getByRole("form", { name: "事業場登録" });
  await workplace.getByLabel("事業場名").fill("フレックス本社");
  await workplace.getByRole("button", { name: "事業場を登録", exact: true }).click();
  await expect(workplace.getByRole("status")).toContainText("事業場を登録しました");
  const system = page.getByRole("form", { name: "勤務制度作成" });
  await system.getByLabel("制度名", { exact: true }).fill("1か月フレックス");
  await system.getByLabel("適用開始日", { exact: true }).fill(first);
  await system.getByLabel("勤務制度の種類").selectOption("flex");
  await expect(system.getByLabel("清算期間の契約時間（時間）", { exact: true })).toHaveValue("160");
  await system.getByLabel("フレックス労使協定の名称・版・保存場所").fill("サンプル労使協定・第1版・労務保管庫");
  await system.getByLabel("始業・終業の自主決定を定めた就業規則の参照").fill("サンプル就業規則第10条");
  for (const checkbox of await system.getByRole("checkbox").all()) await checkbox.check();
  const created = page.waitForResponse(
    (r) => r.url().endsWith("/api/attendance/work-systems") && r.request().method() === "POST",
  );
  await system.getByRole("button", { name: "勤務制度を作成", exact: true }).click();
  const saved = await created;
  expect(saved.status()).toBe(201);
  const workSystem = (await saved.json()) as { id: string };
  await expect(system.getByRole("status")).toContainText("勤務制度を作成しました");
  const origin = new URL(page.url()).origin;
  const send = async (method: string, path: string, data: unknown) => {
    const result = await page.request.fetch(path, { method, data, headers: { origin } });
    expect(result.ok(), path + ": " + (await result.text())).toBe(true);
    return result;
  };
  const organization = (await (await page.request.get("/api/organization")).json()) as { workplaces: { id: string }[] };
  const workplaceId = organization.workplaces[0]!.id;
  const employee = (await (
    await send("POST", "/api/employees", { employeeCode: "F001", name: "フレックス 太郎", hireDate: first })
  ).json()) as { id: string };
  for (const [path, data] of [
    [
      `/api/workplaces/${workplaceId}/work-rule`,
      {
        effectiveFrom: first,
        weekStart: 1,
        closingDay: 0,
        autoDeductBreak: false,
        legalHoliday: { kind: "weekday", day: 0 },
        expectedVersion: null,
      },
    ],
    [
      `/api/workplaces/${workplaceId}/holiday-calendar`,
      { effectiveFrom: first, weekdays: [0, 6], includeNationalHolidays: true, expectedVersion: null },
    ],
    [
      `/api/employees/${employee.id}/employment`,
      {
        effectiveFrom: first,
        workplaceId,
        departmentId: null,
        jobTitle: null,
        employmentType: "regular",
        expectedVersion: null,
      },
    ],
    [
      `/api/employees/${employee.id}/attendance-assignment`,
      {
        effectiveFrom: first,
        workSystemId: workSystem.id,
        weeklyWorkdays: 5,
        leaveGrantClass: "full",
        leaveGrantMethod: "hire_date",
        expectedVersion: null,
      },
    ],
    [
      `/api/workplaces/${workplaceId}/supported-scope`,
      {
        conditions: {
          generalIndustry: true,
          ordinaryWorkers: true,
          noOtherEmployerHours: true,
          weeklyHoliday: true,
          hireDateLeave: true,
        },
        reference: "架空のブラウザ試験用条件",
        idempotencyKey: "flex-browser-scope",
      },
    ],
  ] as const)
    await send(path.endsWith("supported-scope") ? "POST" : "PUT", path, data);
  const fixedSystem = (await (
    await send("POST", "/api/attendance/work-systems", {
      name: "固定勤務",
      effectiveFrom: first,
      definition: { kind: "fixed", schedule: { start: 32400, end: 64800, breakSeconds: 3600 } },
    })
  ).json()) as { id: string };
  const fixedEmployee = (await (
    await send("POST", "/api/employees", { employeeCode: "F002", name: "固定 花子", hireDate: first })
  ).json()) as { id: string };
  await send("PUT", `/api/employees/${fixedEmployee.id}/employment`, {
    effectiveFrom: first,
    workplaceId,
    departmentId: null,
    jobTitle: null,
    employmentType: "regular",
    expectedVersion: null,
  });
  await send("PUT", `/api/employees/${fixedEmployee.id}/attendance-assignment`, {
    effectiveFrom: first,
    workSystemId: fixedSystem.id,
    weeklyWorkdays: 5,
    leaveGrantClass: "full",
    leaveGrantMethod: "hire_date",
    expectedVersion: null,
  });
  await send("POST", "/api/employees", { employeeCode: "F003", name: "未設定 次郎", hireDate: first });
  // Exercise the actual personnel form before opening a separate employee session.
  await page.goto("/leave");
  await page.locator("summary").filter({ hasText: "個別就業制限・産休条件" }).click();
  const protection = page.getByRole("form", { name: "個別就業制限・産休条件", exact: true });
  await protection
    .getByLabel("申出・資格確認・会社規程の根拠", { exact: true })
    .fill("架空の申出書・会社規程・労務保管庫");
  await protection.getByRole("button", { name: "就業制限を追加", exact: true }).click();
  const restriction = protection.getByRole("group", { name: "就業制限 1", exact: true });
  await restriction.getByLabel("制限の種類", { exact: true }).selectOption("no_night_work");
  await restriction.getByLabel("制限の根拠区分", { exact: true }).selectOption("company");
  const nextMonth = addDays(first, 35).slice(0, 7) + "-01";
  await restriction.getByLabel("開始日", { exact: true }).fill(nextMonth);
  await restriction.getByLabel("終了日", { exact: true }).fill(addDays(nextMonth, 14));
  await restriction
    .getByLabel("本人の申出日", { exact: true })
    .fill(new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date()));
  await restriction.getByLabel("対象資格・申出書の参照", { exact: true }).fill("架空の本人申出書");
  await protection.getByLabel("産前産後休業の期間を管理する", { exact: true }).check();
  const due = addDays(first, 100);
  await protection.getByLabel("出産予定日", { exact: true }).fill(due);
  await protection.getByLabel("産前休業の申出開始日", { exact: true }).fill(addDays(due, -41));
  await protection
    .locator('[name="maternityRequestedOn"]')
    .fill(new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date()));
  await protection.getByLabel("フレックス契約時間の取扱い", { exact: true }).selectOption("exclude");
  const protectionSaved = page.waitForResponse(
    (r) => r.url().endsWith(`/employees/${employee.id}/work-protection`) && r.request().method() === "POST",
  );
  await protection.getByRole("button", { name: "個別条件を保存", exact: true }).click();
  expect((await protectionSaved).status()).toBe(200);
  await expect(protection.getByText(/産休の期間/)).toBeVisible();
  await expect(protection.getByLabel("出産予定日", { exact: true })).toHaveValue(due);
  const captureProtection = async (language: "ja" | "en", fileName = "work-protection.png") => {
    const directory =
      process.env.KUMIBASE_CAPTURE_SUPPORT === "1"
        ? join(import.meta.dirname, "../../support/docs/public/screenshots", language)
        : testInfo.outputPath(language);
    await mkdir(directory, { recursive: true });
    const form = page.getByRole("form", {
      name: language === "ja" ? "個別就業制限・産休条件" : "Individual work restrictions and maternity conditions",
      exact: true,
    });
    await form.screenshot({
      path: join(directory, fileName),
      animations: "disabled",
      // Keep the viewport's offscreen skip link out of tall element captures.
      style: ".skip-link:not(:focus) { visibility: hidden; }",
    });
  };
  await captureProtection("ja");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await captureProtection("ja", "work-protection-mobile.png");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "アカウントメニュー" }).click();
  await page.getByRole("link", { name: "マイページ", exact: true }).click();
  await page.getByLabel("表示言語", { exact: true }).selectOption("en");
  await page.getByRole("link", { name: "Back to previous screen", exact: true }).click();
  const englishSummary = page
    .locator("summary")
    .filter({ hasText: "Individual work restrictions and maternity conditions" });
  if ((await englishSummary.locator("..").getAttribute("open")) === null) await englishSummary.click();
  await captureProtection("en", "work-protection-mobile.png");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await captureProtection("en");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("link", { name: "My account", exact: true }).click();
  await page.getByLabel("Language", { exact: true }).selectOption("ja");
  await page.getByRole("link", { name: "元の画面へ戻る", exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  const invitation = (await (
    await send("POST", "/api/invitations", {
      email: "flex@example.test",
      kind: "employee",
      roles: ["member"],
      employeeId: employee.id,
    })
  ).json()) as { url: string };
  const context = await browser.newContext({
    baseURL: baseURL!,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    viewport: { width: 1440, height: 1000 },
  });
  try {
    const member = await context.newPage();
    member.on("pageerror", (error) => errors.push(error.message));
    await member.goto(invitation.url);
    await member.getByLabel("氏名", { exact: true }).fill("フレックス 太郎");
    await member.getByLabel("パスワード", { exact: true }).fill(PASSWORD);
    await member.getByRole("button", { name: "アカウントを作成して参加", exact: true }).click();
    await expect(member.getByRole("button", { name: "出勤", exact: true })).toBeEnabled();
    await member.getByRole("button", { name: "出勤", exact: true }).click();
    await expect(member.getByRole("button", { name: "休憩開始", exact: true })).toBeEnabled();
    // Real admin and HR views must include every employee, including unknown estimates.
    await page.goto("/attendance");
    const overview = page.getByRole("region", { name: "全従業員の見込み一覧", exact: true });
    const table = overview.getByRole("table", { name: "全従業員の見込み表", exact: true });
    await expect(table.getByRole("row")).toHaveCount(4);
    const flexRow = table.getByRole("row").filter({ hasText: "F001" });
    const fixedRow = table.getByRole("row").filter({ hasText: "F002" });
    const unknownRow = table.getByRole("row").filter({ hasText: "F003" });
    await expect(flexRow.getByRole("button", { name: "カレンダーを開く", exact: true })).toBeVisible();
    await expect(fixedRow).toContainText("対象外（固定時間制）");
    await expect(unknownRow).toContainText("設定不足");
    await expect(fixedRow.getByLabel("未計算", { exact: true })).toHaveCount(4);
    await expect(unknownRow.getByLabel("未計算", { exact: true })).toHaveCount(4);
    // Deterministic presentation fixtures make sorting independent of the real date.
    await page.route("**/forecast-summary?*", async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as FlexForecastSummary;
      if (body.employeeId === employee.id || body.employeeId === fixedEmployee.id) {
        body.status = "ready";
        body.reasonCode = null;
        body.workSystem = "flex";
        body.actualSeconds = 3600;
        body.projectedOvertimeSeconds = body.employeeId === employee.id ? 36000 : 0;
        body.projectedShortageSeconds = body.employeeId === employee.id ? 0 : 72000;
      }
      await route.fulfill({ response, json: body });
    });
    await overview.getByRole("button", { name: "一覧を更新", exact: true }).click();
    await expect(flexRow).toContainText("10:00:00");
    const ordering = overview.getByLabel("見込み一覧の並べ替え");
    for (const [sort, firstCode] of [
      ["overtime_desc", "F001"],
      ["overtime_asc", "F002"],
      ["shortage_desc", "F002"],
      ["shortage_asc", "F001"],
      ["employee_code", "F001"],
    ] as const) {
      await ordering.selectOption(sort);
      await expect(table.getByRole("row").nth(1)).toContainText(firstCode);
      if (sort !== "employee_code") await expect(table.getByRole("row").last()).toContainText("F003");
    }
    await page.unroute("**/forecast-summary?*");
    await overview.getByRole("button", { name: "一覧を更新", exact: true }).click();
    await expect(fixedRow).toContainText("対象外（固定時間制）");
    await expect(flexRow.getByRole("button", { name: "カレンダーを開く", exact: true })).toBeVisible();
    const next = new Date(first + "T00:00:00Z");
    next.setUTCMonth(next.getUTCMonth() + 1);
    await page.getByLabel("月度", { exact: true }).fill(next.toISOString().slice(0, 7));
    await flexRow.getByRole("button", { name: "カレンダーを開く", exact: true }).click();
    await expect(page.getByRole("heading", { name: "個人の勤怠", exact: true })).toBeFocused();
    await expect(page.getByLabel("従業員", { exact: true })).toHaveValue(employee.id);
    await expect(page.getByLabel("月度", { exact: true })).toHaveValue(first.slice(0, 7));
    await expect(page.getByRole("region", { name: "勤怠カレンダー", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "見込み一覧に戻る", exact: true }).click();
    await expect(overview.locator("..")).toBeFocused();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    const captureOverview = async (language: "ja" | "en") => {
      const directory =
        process.env.KUMIBASE_CAPTURE_SUPPORT === "1"
          ? join(import.meta.dirname, "../../support/docs/public/screenshots", language)
          : testInfo.outputPath(language);
      await mkdir(directory, { recursive: true });
      await page.mouse.move(0, 0);
      await page
        .getByRole("region", {
          name: language === "ja" ? "全従業員の見込み一覧" : "All-employee forecasts",
          exact: true,
        })
        .locator(".table-scroll")
        .evaluate((element) => {
          element.scrollLeft = 0;
        });
      await page
        .getByRole("region", {
          name: language === "ja" ? "全従業員の見込み一覧" : "All-employee forecasts",
          exact: true,
        })
        .screenshot({ path: join(directory, "forecast-overview.png"), animations: "disabled" });
    };
    await captureOverview("ja");
    await page.getByRole("button", { name: "アカウントメニュー" }).click();
    await page.getByRole("link", { name: "マイページ", exact: true }).click();
    await page.getByLabel("表示言語").selectOption("en");
    await page.getByRole("link", { name: "Back to previous screen", exact: true }).click();
    const englishOverview = page.getByRole("region", { name: "All-employee forecasts", exact: true });
    await expect(englishOverview.getByText("Unsupported (fixed hours)", { exact: true })).toBeVisible();
    await expect(englishOverview.getByText("Setup incomplete", { exact: true })).toBeVisible();
    await captureOverview("en");
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await englishOverview.getByRole("region", { name: "All-employee forecast table", exact: true }).focus();
    await page.keyboard.press("End");
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await send("POST", "/api/employees", { employeeCode: "F004", name: "追加社員", hireDate: first });
    await englishOverview.getByRole("button", { name: "Refresh list", exact: true }).click();
    await expect(englishOverview.getByRole("table").getByRole("row")).toHaveCount(5);
    await expect(englishOverview.getByRole("row").filter({ hasText: "F004" })).toContainText("Setup incomplete");
    const hrInvitation = (await (
      await send("POST", "/api/invitations", { email: "hr@example.test", kind: "external", roles: ["hr"] })
    ).json()) as { url: string };
    const hrContext = await browser.newContext({ baseURL: baseURL!, locale: "ja-JP", timezoneId: "Asia/Tokyo" });
    try {
      const hr = await hrContext.newPage();
      hr.on("pageerror", (error) => errors.push(error.message));
      await hr.goto(hrInvitation.url);
      await hr.getByLabel("氏名", { exact: true }).fill("労務担当");
      await hr.getByLabel("パスワード", { exact: true }).fill(PASSWORD);
      await hr.getByRole("button", { name: "アカウントを作成して参加", exact: true }).click();
      await hr.getByRole("link", { name: "勤怠一覧", exact: true }).click();
      const hrOverview = hr.getByRole("region", { name: "全従業員の見込み一覧", exact: true });
      await expect(hrOverview.getByRole("table").getByRole("row")).toHaveCount(5);
      await hrOverview.getByRole("button", { name: "カレンダーを開く", exact: true }).click();
      await expect(hr.getByRole("region", { name: "勤怠カレンダー", exact: true })).toBeVisible();
    } finally {
      await hrContext.close();
    }
    await member.getByRole("link", { name: "自分の勤怠", exact: true }).click();
    await expect(member.getByRole("region", { name: "全従業員の見込み一覧", exact: true })).toHaveCount(0);
    const forecast = member.getByRole("region", { name: "フレックスの時間外見込み", exact: true });
    await expect(forecast.getByText("清算期間末の時間外見込み", { exact: true })).toBeVisible();
    await expect(forecast.getByRole("alert")).toHaveCount(0);
    const firstMetric = forecast.locator(".stat").first().locator("strong");
    await expect(firstMetric).toHaveText(/\d+:\d\d:\d\d/);
    const calendar = forecast.getByRole("region", { name: "勤怠カレンダー", exact: true });
    await expect(calendar.getByRole("columnheader")).toHaveCount(7);
    const current = (await (
      await member.request.get(
        `/api/attendance/employees/${employee.id}/flex-forecast?workplaceId=${workplaceId}&month=${first.slice(0, 7)}`,
      )
    ).json()) as {
      today: string;
      days: { date: string; editable: boolean; plannedSeconds: number; legalHoliday: boolean }[];
    };
    await expect(calendar.locator('[aria-current="date"]')).toHaveCount(1);
    await expect(calendar.getByRole("button")).toHaveCount(current.days.length);
    const past = current.days.find((day) => day.date < current.today);
    if (past) {
      await calendar.getByRole("button", { name: new RegExp(`^${past.date}の勤怠・予定を開く`) }).click();
      const dialog = member.getByRole("dialog");
      await expect(
        dialog.getByText("過去日の実績はここでは変更できません。修正が必要な場合は訂正申請を利用してください。", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(dialog.getByRole("textbox")).toHaveCount(0);
      await member.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }
    const legal = current.days.find((day) => day.legalHoliday);
    if (legal) {
      await calendar.getByRole("button", { name: new RegExp(`^${legal.date}の勤怠・予定を開く`) }).click();
      await expect(
        member
          .getByRole("dialog")
          .getByText("法定休日です。実績は表示しますが、時間外見込みの勤務予定は入力できません。", { exact: true }),
      ).toBeVisible();
      await expect(member.getByRole("dialog").getByRole("textbox")).toHaveCount(0);
      await member.keyboard.press("Escape");
    }
    const editable =
      current.days.find((day) => day.editable && day.plannedSeconds > 0) ?? current.days.find((day) => day.editable);
    if (editable) {
      const openEditor = async () => {
        const trigger = calendar.getByRole("button", { name: new RegExp(`^${editable.date}の勤怠・予定を開く`) });
        await expect(trigger).toBeEnabled();
        await trigger.focus();
        await member.keyboard.press("Enter");
        await expect(member.getByRole("dialog").getByRole("textbox")).toBeFocused();
      };
      await openEditor();
      await member.getByRole("dialog").getByRole("textbox").fill("25:00:00");
      await member.getByRole("dialog").getByRole("button", { name: "予定を反映して再計算", exact: true }).click();
      await expect(member.getByRole("dialog")).toBeVisible();
      await member.getByRole("dialog").getByRole("textbox").fill("12:00:00");
      await member.route("**/flex-forecast?*", (route) => route.abort("failed"), { times: 1 });
      await member.getByRole("dialog").getByRole("button", { name: "予定を反映して再計算", exact: true }).click();
      await expect(forecast.getByRole("alert")).toBeVisible();
      await expect(calendar.getByRole("button")).toHaveCount(current.days.length);
      await forecast.getByRole("button", { name: "実績ペースの予測へ戻す", exact: true }).click();
      await expect(forecast.getByRole("alert")).toHaveCount(0);
      await openEditor();
      await member.getByRole("dialog").getByRole("textbox").fill("12:00:00");
      const calculated = member.waitForResponse(
        (r) => r.url().includes("/flex-forecast?") && r.request().method() === "POST",
      );
      await member.getByRole("dialog").getByRole("button", { name: "予定を反映して再計算", exact: true }).click();
      const result = await calculated;
      expect(result.status()).toBe(200);
      const body = (await result.json()) as { projectedOvertimeSeconds: number };
      await expect(firstMetric).toHaveText(duration(body.projectedOvertimeSeconds));
      await expect(
        calendar.getByRole("button", { name: new RegExp(`^${editable.date}の勤怠・予定を開く`) }),
      ).toContainText("12:00");
      await expect(
        calendar.getByRole("button", { name: new RegExp(`^${editable.date}の勤怠・予定を開く`) }),
      ).toBeFocused();
    }
    expect((await new AxeBuilder({ page: member }).analyze()).violations).toEqual([]);
    const capture = async (language: "ja" | "en") => {
      await member.mouse.move(0, 0);
      const directory =
        process.env.KUMIBASE_CAPTURE_SUPPORT === "1"
          ? join(import.meta.dirname, "../../support/docs/public/screenshots", language)
          : testInfo.outputPath(language);
      await mkdir(directory, { recursive: true });
      await member
        .getByRole("region", {
          name: language === "ja" ? "フレックスの時間外見込み" : "Flex overtime forecast",
          exact: true,
        })
        .screenshot({ path: join(directory, "flex-forecast.png"), animations: "disabled" });
    };
    await capture("ja");
    await member.getByRole("button", { name: "アカウントメニュー" }).click();
    await member.getByRole("link", { name: "マイページ", exact: true }).click();
    await member.getByLabel("表示言語").selectOption("en");
    await member.getByRole("link", { name: "Back to previous screen", exact: true }).click();
    await expect(member.getByRole("heading", { name: "Flex overtime forecast", exact: true })).toBeVisible();
    await expect(member.getByText("Projected statutory overtime", { exact: true })).toBeVisible();
    await capture("en");
    await member.setViewportSize({ width: 390, height: 844 });
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(member.getByRole("alert")).toHaveCount(0);
    const mobileCalendar = member.getByRole("region", { name: "Attendance calendar", exact: true });
    await expect(mobileCalendar.getByRole("columnheader")).toHaveCount(7);
    await mobileCalendar.getByRole("button").first().click();
    await expect(member.getByRole("dialog")).toBeVisible();
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect((await new AxeBuilder({ page: member }).analyze()).violations).toEqual([]);
    await member.keyboard.press("Escape");
    await member.screenshot({ path: testInfo.outputPath("calendar-mobile.png"), fullPage: true });
    // Presentation fixtures cover month geometry and leave restrictions. Real
    // API arithmetic, authorization and persistence are exercised above and in HTTP tests.
    const seed = (await (
      await member.request.get(
        `/api/attendance/employees/${employee.id}/flex-forecast?workplaceId=${workplaceId}&month=${first.slice(0, 7)}`,
      )
    ).json()) as FlexForecast;
    let scenario = seed;
    await member.route("**/flex-forecast?*", (route) => route.fulfill({ json: scenario }));
    for (const period of [
      { start: "2027-02-01", end: "2027-02-28" },
      { start: "2028-02-01", end: "2028-02-29" },
      { start: "2028-01-16", end: "2028-02-15" },
      { start: "2028-04-16", end: "2028-05-15" },
    ]) {
      const today = addDays(period.start, 2);
      const days = eachDate(period.start, period.end).map((date) => ({
        date,
        actualSeconds: 0,
        recordedSeconds: 0,
        standardDaySeconds: 28800,
        suspended: false,
        paidLeaveSeconds: 0,
        legalHoliday: weekday(date) === 0,
        scheduledHoliday: [0, 6].includes(weekday(date)),
        absent: false,
        missingRecord: date < today && ![0, 6].includes(weekday(date)),
        editable: date >= today && weekday(date) !== 0,
        plannedSeconds: date >= today && ![0, 6].includes(weekday(date)) ? 28800 : 0,
      }));
      const [full, half, absent] = days.filter((day) => day.date > today && !day.scheduledHoliday);
      full!.paidLeaveSeconds = 28800;
      full!.editable = false;
      full!.plannedSeconds = 0;
      half!.paidLeaveSeconds = 14400;
      half!.plannedSeconds = 14400;
      absent!.absent = true;
      absent!.editable = false;
      absent!.plannedSeconds = 0;
      scenario = { ...seed, period, today, days };
      await member.getByRole("button", { name: "Recalculate forecast", exact: true }).click();
      await expect(mobileCalendar.getByText(`${period.start} 〜 ${period.end}`, { exact: true })).toBeVisible();
      await expect(mobileCalendar.getByRole("button")).toHaveCount(days.length);
      const leading = (weekday(period.start) + 6) % 7;
      await expect(
        mobileCalendar.getByRole("row").nth(1).getByRole("cell").nth(leading).getByRole("button"),
      ).toHaveAccessibleName(new RegExp(period.start));
      for (const [day, canEdit] of [
        [full!, false],
        [half!, true],
        [absent!, false],
      ] as const) {
        await mobileCalendar
          .getByRole("button", { name: new RegExp(`^Open attendance and plans for ${day.date}`) })
          .click();
        await expect(member.getByRole("dialog").getByRole("textbox")).toHaveCount(canEdit ? 1 : 0);
        if (canEdit) await expect(member.getByRole("dialog").getByRole("textbox")).toHaveValue("4:00:00");
        await member.keyboard.press("Escape");
      }
      await member.setViewportSize({ width: 320, height: 740 });
      expect(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const last = mobileCalendar.getByRole("button").last();
      const box = await last.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(320);
      await member.setViewportSize({ width: 390, height: 844 });
    }
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test("3か月フレックスの届出と起算日を画面で登録し、清算期間全体のカレンダーを開ける", async ({ page }, testInfo) => {
  await createCompany(page);
  const first = firstOfMonth();
  const origin = new URL(page.url()).origin;
  const send = async (method: string, path: string, data: unknown) => {
    const response = await page.request.fetch(path, { method, data, headers: { origin } });
    expect(response.ok(), path + ": " + (await response.text())).toBe(true);
    return response;
  };
  const workplace = (await (
    await send("POST", "/api/workplaces", {
      name: "複数月フレックス本社",
      timeZone: "Asia/Tokyo",
      specialMeasure: false,
    })
  ).json()) as { id: string };
  await page.goto("/settings");
  const form = page.getByRole("form", { name: "勤務制度作成", exact: true });
  await form.getByLabel("制度名", { exact: true }).fill("3か月清算");
  await form.getByLabel("適用開始日", { exact: true }).fill(first);
  await form.getByLabel("勤務制度の種類", { exact: true }).selectOption("flex");
  await form.getByLabel("清算期間の月数", { exact: true }).selectOption("3");
  await expect(form.getByLabel("清算期間の契約時間（時間）", { exact: true })).toHaveValue("480");
  await form.getByLabel("清算期間の起算日", { exact: true }).fill(first);
  await form.getByLabel("フレックス労使協定の届出日", { exact: true }).fill(first);
  await form.getByLabel("フレックス労使協定の名称・版・保存場所", { exact: true }).fill("架空の届出済み労使協定");
  await form.getByLabel("始業・終業の自主決定を定めた就業規則の参照", { exact: true }).fill("架空の就業規則");
  for (const checkbox of await form.getByRole("checkbox").all()) await checkbox.check();
  const created = page.waitForResponse(
    (response) => response.url().endsWith("/api/attendance/work-systems") && response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "勤務制度を作成", exact: true }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  const system = (await response.json()) as { id: string };
  const employee = (await (
    await send("POST", "/api/employees", { employeeCode: "F301", name: "複数月 太郎", hireDate: first })
  ).json()) as { id: string };
  for (const [path, data] of [
    [
      `/api/workplaces/${workplace.id}/work-rule`,
      {
        effectiveFrom: first,
        weekStart: 1,
        closingDay: 0,
        autoDeductBreak: false,
        legalHoliday: { kind: "weekday", day: 0 },
        expectedVersion: null,
      },
    ],
    [
      `/api/workplaces/${workplace.id}/holiday-calendar`,
      { effectiveFrom: first, weekdays: [0, 6], includeNationalHolidays: false, expectedVersion: null },
    ],
    [
      `/api/employees/${employee.id}/employment`,
      {
        effectiveFrom: first,
        workplaceId: workplace.id,
        departmentId: null,
        jobTitle: null,
        employmentType: "regular",
        expectedVersion: null,
      },
    ],
    [
      `/api/employees/${employee.id}/attendance-assignment`,
      {
        effectiveFrom: first,
        workSystemId: system.id,
        weeklyWorkdays: 5,
        leaveGrantClass: "full",
        leaveGrantMethod: "hire_date",
        expectedVersion: null,
      },
    ],
  ] as const)
    await send("PUT", path, data);
  await page.goto("/attendance");
  const overview = page.getByRole("region", { name: "全従業員の見込み一覧", exact: true });
  await overview
    .getByRole("row")
    .filter({ hasText: "F301" })
    .getByRole("button", { name: "カレンダーを開く", exact: true })
    .click();
  const calendar = page.getByRole("region", { name: "勤怠カレンダー", exact: true });
  const end = new Date(first + "T00:00:00Z");
  end.setUTCMonth(end.getUTCMonth() + 3);
  end.setUTCDate(0);
  const final = end.toISOString().slice(0, 10),
    days = eachDate(first, final).length;
  await expect(calendar.getByRole("button")).toHaveCount(days);
  await expect(calendar).toContainText(first + " 〜 " + final);
  await page.locator("details.flex-calculation-details > summary").click();
  await expect(
    page
      .locator(".data-list > div")
      .filter({ has: page.locator("dt", { hasText: "清算期間の契約時間" }) })
      .locator("dd"),
  ).toHaveText("480:00:00");
  const directory =
    process.env.KUMIBASE_CAPTURE_SUPPORT === "1"
      ? join(import.meta.dirname, "../../support/docs/public/screenshots/ja")
      : testInfo.outputPath("ja");
  await mkdir(directory, { recursive: true });
  await calendar.screenshot({ path: join(directory, "multi-month-flex.png"), animations: "disabled" });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "アカウントメニュー" }).click();
  await page.getByRole("link", { name: "マイページ", exact: true }).click();
  await page.getByLabel("表示言語", { exact: true }).selectOption("en");
  await page.getByRole("link", { name: "Back to previous screen", exact: true }).click();
  const enDirectory =
    process.env.KUMIBASE_CAPTURE_SUPPORT === "1"
      ? join(import.meta.dirname, "../../support/docs/public/screenshots/en")
      : testInfo.outputPath("en");
  await mkdir(enDirectory, { recursive: true });
  await page
    .getByRole("region", { name: "Attendance calendar", exact: true })
    .screenshot({ path: join(enDirectory, "multi-month-flex.png"), animations: "disabled" });
  await page.goto("/employees");
  await page.getByRole("button", { name: /F301/ }).click();
  await page.locator("summary").filter({ hasText: "Register or correct retirement date" }).click();
  const retirement = page.getByRole("form", { name: "Retirement date settings", exact: true });
  await retirement.getByLabel("Employment end date", { exact: true }).fill(addDays(first, 14));
  await retirement
    .getByLabel("Evidence for the retirement request and effective date", { exact: true })
    .fill("Synthetic employee request and effective date review");
  const retired = page.waitForResponse(
    (result) => result.url().endsWith(`/employees/${employee.id}/retirement`) && result.request().method() === "POST",
  );
  await retirement.getByRole("button", { name: "Save retirement date", exact: true }).click();
  expect((await retired).status()).toBe(200);
  await expect(retirement.getByRole("status")).toContainText("Retirement date recorded.");
});
