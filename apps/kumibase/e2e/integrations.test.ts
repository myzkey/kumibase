import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { AxeBuilder } from "@axe-core/playwright";

import { createCompany } from "./attendance-setup.ts";
import { test, expect } from "./fixtures.ts";

test("管理者が外部APIキー・Webhook・履歴を管理し、秘密情報を画面遷移で破棄する @critical", async ({
  page,
  appURL,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await createCompany(page);
  await page.getByRole("link", { name: "外部連携", exact: true }).click();
  await expect(page.getByRole("heading", { name: "外部連携", exact: true })).toBeVisible();
  const issue = page.getByRole("region", { name: "外部APIキーを発行", exact: true });
  await issue.getByLabel("連携名", { exact: true }).fill("Payroll test");
  await issue.getByLabel("有効期限").fill(new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 16));
  await issue.getByLabel("従業員の基本情報を読む").check();
  await issue.getByRole("button", { name: "APIキーを発行", exact: true }).click();
  const secretField = page.getByLabel("発行した秘密情報", { exact: true });
  await expect(secretField).toBeVisible();
  const secret = await secretField.inputValue();
  expect(secret).toMatch(/^kb_/);
  const result = await fetch(appURL + "/api/external/v1/employees", { headers: { authorization: `Bearer ${secret}` } });
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({ total: 0 });
  expect(
    await page.evaluate(() =>
      JSON.stringify([
        Object.keys(localStorage).map((key) => localStorage.getItem(key)),
        Object.keys(sessionStorage).map((key) => sessionStorage.getItem(key)),
      ]),
    ),
  ).not.toContain(secret);
  await page.getByRole("button", { name: /アカウントメニュー/ }).click();
  await page.getByRole("link", { name: "マイページ", exact: true }).click();
  await page.getByRole("link", { name: "元の画面へ戻る", exact: true }).click();
  await expect(secretField).toHaveCount(0);
  const notifications = page.getByRole("region", { name: "Webhook通知", exact: true });
  await notifications.getByLabel("連携名", { exact: true }).fill("Operations hook");
  await notifications.getByLabel("通知先URL").fill("https://hooks.example.test/events");
  await notifications.getByLabel("従業員を登録", { exact: true }).check();
  await notifications.getByRole("button", { name: "通知先を登録", exact: true }).click();
  await expect(secretField).toBeVisible();
  expect(await secretField.inputValue()).toMatch(/^kbwh_/);
  await page.getByRole("button", { name: "秘密情報を閉じる" }).click();
  const settings = await page.request.get(appURL + "/api/integrations");
  const configuration = await settings.json();
  const event = await page.request.post(appURL + "/api/employees", {
    headers: { origin: appURL },
    data: { employeeCode: "HOOK001", name: "Webhook fixture", hireDate: "2026-12-01" },
  });
  expect(event.status()).toBe(201);
  await page.getByRole("button", { name: "配信履歴を開く", exact: true }).click();
  await expect(page.getByRole("region", { name: "Webhook配信履歴", exact: true })).toBeVisible();
  await expect
    .poll(async () => {
      const response = await page.request.get(
        `${appURL}/api/integrations/webhooks/${configuration.webhooks[0].id}/deliveries`,
      );
      const delivery = (await response.json()).items[0];
      return Boolean(delivery && delivery.attempts > 0 && delivery.status !== "inflight");
    })
    .toBe(true);
  await page.getByRole("button", { name: "履歴を更新", exact: true }).click();
  await page.getByRole("button", { name: "試行履歴", exact: true }).click();
  await expect(page.getByText("配信を完了できませんでした。", { exact: false })).toBeVisible();
  const replay = page.waitForResponse(
    (response) => response.url().endsWith("/retry") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "再送を依頼", exact: true }).click();
  expect((await replay).status()).toBe(200);
  await page.getByRole("button", { name: "キーを失効", exact: true }).click();
  await expect(page.getByText("失効済み", { exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await page.screenshot({ path: testInfo.outputPath("integrations-ja-desktop.png"), fullPage: true });
  if (process.env.KUMIBASE_CAPTURE_SUPPORT === "1") {
    const directory = join(import.meta.dirname, "../../support/docs/public/screenshots/ja");
    await mkdir(directory, { recursive: true });
    await page.screenshot({ path: join(directory, "integrations.png"), fullPage: true });
  }
  expect(
    (await fetch(appURL + "/api/external/v1/employees", { headers: { authorization: `Bearer ${secret}` } })).status,
  ).toBe(401);
  await page.getByRole("button", { name: /アカウントメニュー/ }).click();
  await page.getByRole("link", { name: "マイページ", exact: true }).click();
  await page.locator(".language-selector select").selectOption("en");
  await page.getByRole("link", { name: "Back to previous screen", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Integrations", exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  await page.screenshot({ path: testInfo.outputPath("integrations-en-desktop.png"), fullPage: true });
  if (process.env.KUMIBASE_CAPTURE_SUPPORT === "1") {
    const directory = join(import.meta.dirname, "../../support/docs/public/screenshots/en");
    await mkdir(directory, { recursive: true });
    await page.screenshot({ path: join(directory, "integrations.png"), fullPage: true });
  }
  let english = await page.locator("main").innerText();
  english = english.replaceAll("株式会社 くみベース", "");
  expect(english).not.toMatch(/[ぁ-んァ-ヶ一-龠]/u);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("heading", { name: "Integrations", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("integrations-en-mobile.png"), fullPage: true });
  expect(errors).toEqual([]);
});
