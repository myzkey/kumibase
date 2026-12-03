import type { Page } from "@playwright/test";

import { expect, PASSWORD, SETUP_TOKEN } from "./fixtures.ts";

export async function createCompany(page: Page) {
  await page.goto("/");
  await page.getByLabel("セットアップトークン").fill(SETUP_TOKEN);
  await page.getByLabel("会社名", { exact: true }).fill("株式会社 くみベース");
  await page.getByLabel("管理者のメールアドレス").fill("admin@example.test");
  await page.getByRole("button", { name: "会社を登録して次へ" }).click();
  await page.getByLabel("氏名", { exact: true }).fill("管理者 花子");
  await page.getByLabel("パスワード", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "アカウントを作成して参加" }).click();
  await expect(page.getByRole("heading", { name: "打刻", exact: true })).toBeVisible();
}
export const firstOfMonth = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date())
    .slice(0, 7) + "-01";
export async function configure(page: Page, first = firstOfMonth(), hourly = false) {
  await page.getByRole("link", { name: "設定", exact: true }).click();
  const workplace = page.getByRole("form", { name: "事業場登録" });
  await workplace.getByLabel("事業場名").fill("東京本社");
  await workplace.getByRole("button", { name: "事業場を登録", exact: true }).click();
  await expect(workplace.getByRole("status")).toContainText("事業場を登録しました");
  const system = page.getByRole("form", { name: "勤務制度作成" });
  await system.getByLabel("制度名", { exact: true }).fill("通常勤務 9〜18時");
  await system.getByLabel("適用開始日", { exact: true }).fill(first);
  await system.getByRole("button", { name: "勤務制度を作成", exact: true }).click();
  await expect(system.getByRole("status")).toContainText("勤務制度を作成しました");
  const rule = page.getByRole("form", { name: "就業規則設定" });
  await rule.getByLabel("適用開始日").fill(first);
  await rule.getByRole("button", { name: "保存する", exact: true }).click();
  await expect(rule.getByRole("status")).toContainText("保存しました");
  const calendar = page.getByRole("form", { name: "休日カレンダー設定" });
  await calendar.getByLabel("適用開始日").fill(first);
  await calendar.getByRole("button", { name: "保存する", exact: true }).click();
  await expect(calendar.getByRole("status")).toContainText("保存しました");
  const scope = page.getByRole("form", { name: "対応範囲確認" });
  for (const checkbox of await scope.locator('input[type="checkbox"]').all()) await checkbox.check();
  await scope.getByLabel("確認した規程・雇用状況の資料").fill("就業規則と全従業員の雇用状況を確認した記録");
  await scope.getByRole("button", { name: "確認を記録", exact: true }).click();
  await expect(scope.getByRole("status")).toContainText("対応範囲の確認を記録しました");
  await page.getByRole("link", { name: "従業員台帳", exact: true }).click();
  await page.getByRole("button", { name: "＋ 従業員を登録", exact: true }).click();
  const employee = page.getByRole("form", { name: "従業員登録" });
  await employee.getByLabel("社員番号").fill("E001");
  await employee.getByLabel("氏名", { exact: true }).fill("山田 太郎");
  await employee.getByLabel("入社日").fill(first);
  await employee.getByRole("button", { name: "従業員を登録", exact: true }).click();
  await page.getByRole("button", { name: /山田 太郎 E001/ }).click();
  await page.getByRole("button", { name: "雇用条件", exact: true }).click();
  const employment = page.getByRole("form", { name: "雇用条件設定" });
  await employment.getByLabel("事業場", { exact: true }).selectOption({ label: "東京本社" });
  await employment.getByRole("button", { name: "保存する", exact: true }).click();
  await expect(employment.getByRole("status")).toContainText("保存しました");
  await page.getByRole("button", { name: "勤怠の割り当て", exact: true }).click();
  const assignment = page.getByRole("form", { name: "勤怠割り当て設定" });
  await assignment.getByLabel("勤務制度", { exact: true }).selectOption({ label: "通常勤務 9〜18時" });
  await assignment.getByLabel("週の所定労働日数").selectOption("5");
  if (hourly) {
    await assignment.getByLabel("時間単位年休の労使協定があり、適用対象となっている").check();
    await assignment.getByLabel("労使協定の名称・版・保存場所").fill("労使協定H001・2時間単位の対象者");
    await assignment.getByLabel("時間年休の年の起算月日").fill("04-01");
    await assignment.getByLabel("時間年休1日相当の時間数").fill("8");
    await assignment.getByLabel("時間年休の取得単位（時間）").fill("2");
  }
  await assignment.getByRole("button", { name: "保存する", exact: true }).click();
  await expect(page.getByText("通常勤務 9〜18時 ／ 通常付与")).toBeVisible();
}
export async function invite(page: Page) {
  await page.getByRole("link", { name: "ユーザーの招待", exact: true }).click();
  await page.getByLabel("メールアドレス", { exact: true }).fill("member@example.test");
  await page.getByLabel("紐付ける従業員").selectOption({ label: "E001　山田 太郎" });
  await page.getByRole("button", { name: "招待を発行する" }).click();
  await expect(page.getByLabel("本人に渡すリンク")).toBeVisible();
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true }));
  await page.getByRole("button", { name: "リンクをコピー", exact: true }).click();
  await expect(
    page.getByText("自動コピーできませんでした。上のリンクを選択してコピーしてください。", { exact: true }),
  ).toBeVisible();
  return await page.getByLabel("本人に渡すリンク").inputValue();
}
export async function joinMember(page: Page, url: string) {
  await page.goto(url);
  await page.getByLabel("氏名", { exact: true }).fill("山田 太郎");
  await page.getByLabel("パスワード", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "アカウントを作成して参加" }).click();
  await expect(page.getByRole("button", { name: "出勤", exact: true })).toBeEnabled();
}
