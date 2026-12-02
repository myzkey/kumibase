import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { messagesEn } from "../src/i18n/messages-en.ts";
import { test, expect, PASSWORD, SETUP_TOKEN } from "./fixtures.ts";

const en = (key: keyof typeof messagesEn) => messagesEn[key];
const company = "株式会社 くみベース",
  person = "管理者 花子",
  workplaceName = "東京本社";
async function switchLanguage(page: Page, language: "ja" | "en") {
  const inAccount = !(await page.locator(".language-selector select").isVisible());
  if (inAccount) {
    await page.getByRole("button", { name: /アカウントメニュー|Account menu/ }).click();
    await page.getByRole("link", { name: /^(マイページ|My account)$/ }).click();
  }
  await page.locator(".language-selector select").selectOption(language);
  await expect(page.locator("html")).toHaveAttribute("lang", language);
  if (inAccount) await page.getByRole("link", { name: /^(元の画面へ戻る|Back to previous screen)$/ }).click();
}
async function noUntranslatedText(page: Page) {
  let text = await page.locator("body").innerText();
  for (const value of ["日本語", company, person, workplaceName]) text = text.replaceAll(value, "");
  expect(text).not.toMatch(/[ぁ-んァ-ヶ一-龠]/u);
}
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
async function createCompany(page: Page) {
  await page.goto("/");
  await switchLanguage(page, "en");
  await page.getByLabel(en("セットアップトークン")).fill(SETUP_TOKEN);
  await page.getByLabel(en("会社名"), { exact: true }).fill(company);
  await page.getByLabel(en("管理者のメールアドレス")).fill("admin@example.test");
  await page.getByRole("button", { name: en("会社を登録して次へ") }).click();
  await page.getByLabel(en("氏名"), { exact: true }).fill(person);
  await page.getByLabel(en("パスワード"), { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: en("アカウントを作成して参加") }).click();
  await expect(page.getByRole("heading", { name: en("打刻"), exact: true })).toBeVisible();
}

test("language switching preserves setup input and re-localises an existing server error", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "会社を登録して次へ" }).click();
  expect(
    await page
      .getByLabel("セットアップトークン")
      .evaluate((input) => (input instanceof HTMLInputElement ? input.validationMessage : "")),
  ).toBe("入力または選択してください。");
  await switchLanguage(page, "en");
  await page.getByRole("button", { name: en("会社を登録して次へ") }).click();
  expect(
    await page
      .getByLabel(en("セットアップトークン"))
      .evaluate((input) => (input instanceof HTMLInputElement ? input.validationMessage : "")),
  ).toBe("Enter a value or make a selection.");
  await switchLanguage(page, "ja");
  await page.getByLabel("会社名", { exact: true }).fill(company);
  await page.getByLabel("管理者のメールアドレス").fill("admin@example.test");
  await page.getByLabel("セットアップトークン").fill("wrong-token-with-enough-characters-0123456789");
  await switchLanguage(page, "en");
  await expect(page.getByLabel(en("会社名"), { exact: true })).toHaveValue(company);
  await expect(page).toHaveTitle("kumibase — Attendance & HR");
  await noUntranslatedText(page);
  const responsePromise = page.waitForResponse(
    (response) => response.url().endsWith("/api/setup") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: en("会社を登録して次へ") }).click();
  const response = await responsePromise;
  expect(response.headers()["content-language"]).toBe("en");
  expect(response.request().headers()["accept-language"]).toBe("en");
  expect((await response.json()).code).toBe("invalid_setup_token");
  await expect(page.getByRole("alert")).toContainText("The setup token is incorrect.");
  await switchLanguage(page, "ja");
  await expect(page.getByRole("alert")).toContainText("セットアップトークン");
  await expect(page.getByLabel("会社名", { exact: true })).toHaveValue(company);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  await switchLanguage(page, "en");
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({ path: "../../docs/reviews/attendance/evidence/i18n-setup-mobile.png", fullPage: true });
});

test("English administration, live success messages and all primary screens retain business data", async ({ page }) => {
  await createCompany(page);
  await page.getByRole("link", { name: en("設定"), exact: true }).click();
  const form = page.getByRole("form", { name: en("事業場登録") });
  await form.getByLabel(en("事業場名")).fill(workplaceName);
  const responsePromise = page.waitForResponse(
    (response) => response.url().endsWith("/api/workplaces") && response.request().method() === "POST",
  );
  await form.getByRole("button", { name: en("事業場を登録"), exact: true }).click();
  const response = await responsePromise;
  expect(response.request().postDataJSON().name).toBe(workplaceName);
  await expect(form.getByRole("status")).toContainText("Workplace registered");
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") writes.push(request.url());
  });
  await switchLanguage(page, "ja");
  await expect(page.getByRole("form", { name: "事業場登録" }).getByRole("status")).toContainText(
    "事業場を登録しました",
  );
  await switchLanguage(page, "en");
  await expect(form.getByRole("status")).toContainText("Workplace registered");
  expect(writes).toEqual([]);
  for (const key of [
    "従業員台帳",
    "勤怠一覧",
    "申請・承認",
    "休暇管理",
    "労務文書と保存",
    "締め・出力",
    "監査履歴",
    "利用者の権限",
    "ユーザーの招待",
    "設定",
  ] as const) {
    await page.getByRole("link", { name: en(key), exact: true }).click();
    await expect(page.locator("main h1")).toBeVisible();
    if (key === "監査履歴") {
      const companyRecord = page
        .getByRole("article")
        .filter({ has: page.getByRole("heading", { name: "Company registered", exact: true }) });
      await expect(companyRecord).toContainText("Enterprise size");
      await expect(companyRecord).toContainText("Small or medium enterprise");
      const invitationRecord = page
        .getByRole("article")
        .filter({ has: page.getByRole("heading", { name: "Invitation issued", exact: true }) });
      await expect(invitationRecord).toContainText("Initial administrator");
      await expect(invitationRecord).toContainText("Administrator");
      await expect(page.locator("main")).not.toContainText("tenant.create");
      await expect(page.locator("main")).not.toContainText("bootstrap_admin");
      const beforeSwitch = writes.length;
      await switchLanguage(page, "ja");
      await expect(page.getByRole("heading", { name: "会社を登録", exact: true })).toBeVisible();
      await expect(page.locator("main")).toContainText("中小企業");
      await expect(page.locator("main")).toContainText("初回管理者");
      await switchLanguage(page, "en");
      await expect(companyRecord).toBeVisible();
      expect(writes.length).toBe(beforeSwitch);
    }
    await noUntranslatedText(page);
    await noOverflow(page);
  }
  const schedule = page.getByRole("form", { name: en("勤務制度作成") });
  await schedule.getByLabel(en("制度名"), { exact: true }).fill("Unfinished schedule");
  await switchLanguage(page, "ja");
  await expect(page.getByRole("form", { name: "勤務制度作成" }).getByLabel("制度名", { exact: true })).toHaveValue(
    "Unfinished schedule",
  );
  await switchLanguage(page, "en");
  await expect(schedule.getByLabel(en("制度名"), { exact: true })).toHaveValue("Unfinished schedule");
  const breakDuration = schedule.getByLabel(en("休憩時間"), { exact: true });
  await expect(breakDuration).toHaveAttribute("type", "text");
  await breakDuration.fill("1:60:00");
  expect(
    await breakDuration.evaluate((input) => input instanceof HTMLInputElement && input.validity.patternMismatch),
  ).toBe(true);
  await breakDuration.fill("1:02:03");
  const systemResponse = page.waitForResponse(
    (systemReply) =>
      systemReply.url().endsWith("/api/attendance/work-systems") && systemReply.request().method() === "POST",
  );
  await schedule.getByRole("button", { name: en("勤務制度を作成"), exact: true }).click();
  expect((await systemResponse).request().postDataJSON().definition.schedule.breakSeconds).toBe(3723);
  await expect(schedule.getByRole("status")).toContainText("Work system created");
  await page.setViewportSize({ width: 1440, height: 1000 });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({ path: "../../docs/reviews/attendance/evidence/i18n-settings-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await noOverflow(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({ path: "../../docs/reviews/attendance/evidence/i18n-settings-mobile.png", fullPage: true });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByLabel(en("会社"), { exact: true })).toContainText(company);
});

test("my account is a full page with retained work, keyboard navigation, mobile layout and language persistence", async ({
  page,
}, testInfo) => {
  await createCompany(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("link", { name: en("設定"), exact: true }).click();
  const form = page.getByRole("form", { name: en("事業場登録") });
  await form.getByLabel(en("事業場名")).fill("Unfinished workplace");
  await expect(page.getByLabel(en("表示言語"), { exact: true })).toHaveCount(0);
  const headingBounds = await page.locator("main h1").boundingBox();
  expect(headingBounds?.y).toBeLessThan(80);
  const trigger = page.getByRole("button", { name: en("アカウントメニュー") });
  const triggerBounds = await trigger.boundingBox();
  expect(triggerBounds?.y).toBeGreaterThan(850);
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("link", { name: en("マイページ"), exact: true })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("account-menu-desktop.png") });
  await page.keyboard.press("Escape");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.locator("main h1").click();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await page.getByRole("link", { name: en("マイページ"), exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole("heading", { name: en("マイページ"), exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(form).not.toBeVisible();
  await expect(page.locator("main")).toBeFocused();
  await expect(page.locator("main")).toContainText("admin@example.test");
  await expect(page.getByRole("button", { name: en("アカウントメニュー") })).toHaveAttribute("aria-expanded", "false");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("account-page-desktop.png") });
  await page.getByLabel(en("表示言語")).selectOption("ja");
  await expect(page.getByRole("heading", { name: "マイページ", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "元の画面へ戻る", exact: true }).click();
  await expect(page.getByRole("form", { name: "事業場登録" }).getByLabel("事業場名")).toHaveValue(
    "Unfinished workplace",
  );
  await page.goBack();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole("heading", { name: "マイページ", exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("form", { name: "事業場登録" }).getByLabel("事業場名")).toHaveValue(
    "Unfinished workplace",
  );
  await page.getByRole("button", { name: "アカウントメニュー" }).click();
  await page.getByRole("link", { name: "マイページ", exact: true }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  await expect(page.getByRole("heading", { name: "マイページ", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "元の画面へ戻る", exact: true })).toHaveAttribute("href", "/punch");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "アカウントメニュー" }).click();
  await noOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("account-menu-mobile.png"), fullPage: true });
  await page.getByRole("link", { name: "マイページ", exact: true }).click();
  await noOverflow(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("account-page-mobile.png"), fullPage: true });
  await page.getByLabel("表示言語").selectOption("en");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("button", { name: en("ログアウト"), exact: true }).click();
  await expect(page.getByRole("button", { name: en("ログイン"), exact: true })).toBeVisible();
});

test("browser preferences, saved priority, cross-tab changes and storage failure", async ({ browser, appURL }) => {
  const context = await browser.newContext({ locale: "en-US", timezoneId: "America/Los_Angeles" });
  const page = await context.newPage();
  try {
    await page.goto(appURL);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    const other = await context.newPage();
    await other.goto(appURL);
    await switchLanguage(page, "ja");
    await expect(other.locator("html")).toHaveAttribute("lang", "ja");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "ja");
    await page.evaluate(() => localStorage.removeItem("kumibase.language"));
    await expect(other.locator("html")).toHaveAttribute("lang", "en");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.evaluate(() => localStorage.setItem("kumibase.language", "ja"));
    await expect(other.locator("html")).toHaveAttribute("lang", "ja");
    await page.evaluate(() => localStorage.clear());
    await expect(other.locator("html")).toHaveAttribute("lang", "en");
    await page.addInitScript(() =>
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("blocked");
        },
      }),
    );
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await switchLanguage(page, "ja");
    await expect(page.getByLabel("会社名", { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
  const unsupported = await browser.newContext({ locale: "fr-FR" });
  try {
    const fallback = await unsupported.newPage();
    await fallback.goto(appURL);
    await expect(fallback.locator("html")).toHaveAttribute("lang", "ja");
  } finally {
    await unsupported.close();
  }
});
