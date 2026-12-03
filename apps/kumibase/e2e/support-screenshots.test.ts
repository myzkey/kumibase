import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import type { Locator, Page } from "@playwright/test";

import { messagesEn } from "../src/i18n/messages-en.ts";
import { configure, createCompany, firstOfMonth, invite, joinMember } from "./attendance-setup.ts";
import { expect, test } from "./fixtures.ts";

// Opt in because these files are public documentation assets, not test-result artifacts.
test.skip(
  process.env.KUMIBASE_CAPTURE_SUPPORT !== "1",
  "Run pnpm docs:screenshots to refresh the public guide images.",
);

async function switchLanguage(page: Page, language: "ja" | "en") {
  const needsAccount = !(await page.locator(".language-selector select").isVisible());
  if (needsAccount) {
    await page.getByRole("button", { name: /アカウントメニュー|Account menu/ }).click();
    await page.getByRole("link", { name: /^(マイページ|My account)$/ }).click();
  }
  await page.locator(".language-selector select").selectOption(language);
  await expect(page.locator("html")).toHaveAttribute("lang", language);
  if (needsAccount) await page.getByRole("link", { name: /^(元の画面へ戻る|Back to previous screen)$/ }).click();
}

async function capture(page: Page, name: string, region?: () => Locator) {
  for (const language of ["ja", "en"] as const) {
    await switchLanguage(page, language);
    await expect(page.getByText(/^(読み込み中…|Loading…)$/)).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    const directory = join(import.meta.dirname, "../../support/docs/public/screenshots", language);
    await mkdir(directory, { recursive: true });
    const options = { path: join(directory, name + ".png"), animations: "disabled" as const };
    if (region) await region().screenshot(options);
    else {
      // Returning from account settings changes the document height. Let layout
      // settle before resetting the scroll position, so headings are not cropped.
      await page.evaluate(async () => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        await new Promise(requestAnimationFrame);
        window.scrollTo({ top: 0, left: 0, behavior: "instant" });
        await new Promise(requestAnimationFrame);
      });
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await page.screenshot(options);
    }
  }
  await switchLanguage(page, "ja");
}

test("capture the employee and HR guide with synthetic company data", async ({ page, browser, baseURL }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByLabel("会社名", { exact: true }).fill("株式会社 くみベース");
  await page.getByLabel("管理者のメールアドレス").fill("admin@example.test");
  // The setup token stays empty in both public images.
  await capture(page, "company-setup");
  await createCompany(page);
  const start = new Date(firstOfMonth() + "T00:00:00Z");
  start.setUTCMonth(start.getUTCMonth() - 1);
  const exampleDate = start.toISOString().slice(0, 10);
  await configure(page, exampleDate);
  await page.getByRole("button", { name: "登録フォームを閉じる", exact: true }).click();
  await capture(page, "employee-assignment", () => page.locator("main"));
  await page.getByRole("link", { name: "設定", exact: true }).click();
  await capture(page, "work-rules", () =>
    page.getByRole("form", { name: /^(就業規則設定|Work rule settings)$/ }).locator(".."),
  );
  const url = await invite(page);
  const context = await browser.newContext({
    baseURL: baseURL!,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    viewport: { width: 1440, height: 1000 },
  });
  try {
    const member = await context.newPage();
    member.on("pageerror", (error) => errors.push(error.message));
    await joinMember(member, url);
    await capture(member, "punch-ready");
    await member.getByRole("button", { name: "出勤", exact: true }).click();
    await expect(member.getByRole("button", { name: "休憩開始", exact: true })).toBeEnabled();
    await capture(member, "punch-working");
    await member.setViewportSize({ width: 390, height: 844 });
    await capture(member, "punch-mobile");
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await member.setViewportSize({ width: 1440, height: 1000 });
    await member.getByRole("button", { name: "休憩開始", exact: true }).click();
    await expect(member.getByRole("button", { name: "休憩終了", exact: true })).toBeEnabled();
    await member.getByRole("button", { name: "休憩終了", exact: true }).click();
    await expect(member.getByRole("button", { name: "退勤", exact: true })).toBeEnabled();
    await member.getByRole("button", { name: "退勤", exact: true }).click();
    await expect(member.getByRole("button", { name: "退勤", exact: true })).toBeDisabled();
    await member.getByRole("link", { name: "自分の勤怠", exact: true }).click();
    await expect(member.getByRole("table")).toBeVisible();
    await capture(member, "attendance-month");
    await member.getByRole("link", { name: "申請・承認", exact: true }).click();
    const form = member.getByRole("form", { name: "勤怠申請" });
    // A past example, still inside the configured employment period. It is a pending
    // request, not an invented attendance record in a real employee database.
    const date = exampleDate;
    await form.getByLabel("勤務日", { exact: true }).fill(date);
    await form.getByLabel("打刻の種類").selectOption("clock_in");
    await form.getByLabel("正しい日時").fill(date + "T09:00:00");
    await form
      .getByLabel("理由", { exact: true })
      .fill("勤務記録と照合し、出勤打刻の漏れを申請 / Missing clock-in verified against work records");
    await capture(member, "correction-request", () => member.locator("main .panel").first());
    const posted = member.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/api/attendance/requests"),
    );
    await form.getByRole("button", { name: "申請する", exact: true }).click();
    expect((await posted).status()).toBe(200);
    await page.getByRole("link", { name: "申請・承認", exact: true }).click();
    await expect(page.getByRole("button", { name: "判断を記録", exact: true })).toBeVisible();
    await capture(page, "request-approval", () => page.getByRole("article").first());
    await page.getByRole("link", { name: "休暇管理", exact: true }).click();
    await expect(page.getByRole("button", { name: "確認して付与", exact: true })).toBeEnabled();
    await capture(page, "leave-management");
    await page.getByRole("link", { name: "締め・出力", exact: true }).click();
    await expect(page.getByLabel("対象月度", { exact: true })).toBeVisible();
    await capture(page, "monthly-closing");
    await member.getByRole("button", { name: "アカウントメニュー" }).click();
    await member.getByRole("link", { name: "マイページ", exact: true }).click();
    await capture(member, "account-language");
    await member.setViewportSize({ width: 390, height: 844 });
    await capture(member, "account-mobile");
    // Only translated interface labels change; sample business names remain as entered.
    await switchLanguage(member, "en");
    await expect(member.getByRole("heading", { name: messagesEn["マイページ"], exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
