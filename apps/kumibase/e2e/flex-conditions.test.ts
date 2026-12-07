import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { AxeBuilder } from "@axe-core/playwright";
import { addDays } from "@kumibase/datetime";

import type { FlexForecast, FlexPeriodConditions } from "../src/client/shared/api/index.ts";
import { createCompany, firstOfMonth } from "./attendance-setup.ts";
import { test, expect } from "./fixtures.ts";

test("時短・休職・復職の条件を日英で登録し、個人カレンダーと契約時間へ反映する @critical", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const capture = async (language: "ja" | "en") => {
    const directory =
      process.env.KUMIBASE_CAPTURE_SUPPORT === "1"
        ? join(import.meta.dirname, "../../support/docs/public/screenshots", language)
        : testInfo.outputPath(language);
    await mkdir(directory, { recursive: true });
    await page
      .getByRole("region", {
        name: language === "ja" ? "個人のフレックス勤務条件" : "Individual flex working conditions",
        exact: true,
      })
      .screenshot({ path: join(directory, "flex-conditions.png"), animations: "disabled" });
  };
  await createCompany(page);
  const first = firstOfMonth(),
    month = first.slice(0, 7);
  const end = new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const origin = new URL(page.url()).origin;
  const send = async (method: string, path: string, data: unknown) => {
    const response = await page.request.fetch(path, { method, data, headers: { origin } });
    expect(response.ok(), path + ": " + (await response.text())).toBe(true);
    return response;
  };
  const workplace = (await (
    await send("POST", "/api/workplaces", { name: "時短テスト事業場", timeZone: "Asia/Tokyo", specialMeasure: false })
  ).json()) as { id: string };
  const system = (await (
    await send("POST", "/api/attendance/work-systems", {
      name: "通常フレックス",
      effectiveFrom: first,
      definition: {
        kind: "flex",
        schedule: null,
        flex: {
          settlementMonths: 1,
          frameBasis: "statutory",
          contractSeconds: 160 * 3600,
          standardDaySeconds: 8 * 3600,
          operationReview: {
            agreementReference: "労使協定第1版",
            rulesReference: "就業規則第10条",
            autonomousStartEnd: true,
            noCarry: true,
          },
        },
      },
    })
  ).json()) as { id: string };
  const employee = (await (
    await send("POST", "/api/employees", { employeeCode: "S001", name: "時短 復職", hireDate: first })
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
  await expect(page.getByRole("heading", { name: "フレックスの時間外見込み", exact: true })).toBeVisible();
  await page.locator("summary").filter({ hasText: "個人のフレックス勤務条件" }).click();
  const form = page.getByRole("form", { name: "個人のフレックス勤務条件", exact: true });
  await form.getByLabel("合意済みの清算期間の契約時間（時間）").fill("120");
  await form.getByLabel("勤務条件の根拠・参照").fill("就業規則第10条・時短復職合意2026版");
  await form.getByRole("button", { name: "勤務条件の期間を追加" }).click();
  await form.getByLabel("期間1の終了日", { exact: true }).fill(addDays(first, 13));
  await form.getByLabel("期間2の開始日", { exact: true }).fill(addDays(first, 14));
  await form.getByRole("button", { name: "勤務条件の期間を追加" }).click();
  await form.getByLabel("期間2の終了日", { exact: true }).fill(addDays(first, 19));
  await form.getByLabel("期間3の開始日", { exact: true }).fill(addDays(first, 20));
  await form.getByLabel("期間3の終了日", { exact: true }).fill(end);
  await form.getByLabel("期間3の標準時間（分）", { exact: true }).fill("360");
  await form.getByRole("group", { name: "勤務条件の期間 2", exact: true }).getByRole("checkbox").check();
  const save = page.waitForResponse((r) => r.url().includes("/flex-conditions?") && r.request().method() === "POST");
  await form.getByRole("button", { name: "勤務条件を保存", exact: true }).click();
  expect((await save).status()).toBe(200);
  await expect(form.getByLabel("期間3の標準時間（分）", { exact: true })).toHaveValue("360");
  const query = `/api/attendance/employees/${employee.id}/flex-forecast?workplaceId=${workplace.id}&month=${month}`;
  const forecast = (await (await page.request.get(query)).json()) as FlexForecast;
  expect(forecast.contractSeconds).toBe(120 * 3600);
  expect(forecast.days.find((d) => d.date === addDays(first, 14))).toMatchObject({
    suspended: true,
    editable: false,
    plannedSeconds: 0,
  });
  expect(forecast.days.find((d) => d.date === addDays(first, 20))).toMatchObject({
    suspended: false,
    standardDaySeconds: 6 * 3600,
  });
  const calendar = page.getByRole("table", { name: "勤怠カレンダー" });
  await calendar.getByRole("button", { name: new RegExp(`^${addDays(first, 14)}の勤怠・予定を開く`) }).click();
  await expect(
    page.getByRole("dialog").getByText("休業の日です。勤務予定は入力できません。", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("textbox")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await capture("ja");
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "アカウントメニュー" }).click();
  await page.getByRole("link", { name: "マイページ", exact: true }).click();
  await page.getByLabel("表示言語").selectOption("en");
  await page.getByRole("link", { name: "Attendance", exact: true }).click();
  const english = page.getByRole("form", { name: "Individual flex working conditions", exact: true });
  if (!(await english.isVisible()))
    await page.locator("summary").filter({ hasText: "Individual flex working conditions" }).click();
  await expect(english.getByLabel("Agreed contract total for the settlement period (hours)")).toHaveValue("120");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await capture("en");
  await english.getByLabel("Working conditions to apply").selectOption("default");
  const restore = page.waitForResponse((r) => r.url().includes("/flex-conditions?") && r.request().method() === "POST");
  await english.getByRole("button", { name: "Save working conditions", exact: true }).click();
  const restored = (await (await restore).json()) as FlexPeriodConditions;
  expect(restored).toMatchObject({ version: 2, conditions: null });
  expect(((await (await page.request.get(query)).json()) as FlexForecast).contractSeconds).toBe(160 * 3600);
  expect(errors).toEqual([]);
});
