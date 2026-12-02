import { readFile } from "node:fs/promises";

import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { test, expect, PASSWORD, SETUP_TOKEN } from "./fixtures.ts";

async function createCompany(page: Page) {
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
const firstOfMonth = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date())
    .slice(0, 7) + "-01";
async function configure(page: Page, first = firstOfMonth(), hourly = false) {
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
async function invite(page: Page) {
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
async function joinMember(page: Page, url: string) {
  await page.goto(url);
  await page.getByLabel("氏名", { exact: true }).fill("山田 太郎");
  await page.getByLabel("パスワード", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "アカウントを作成して参加" }).click();
  await expect(page.getByRole("button", { name: "出勤", exact: true })).toBeEnabled();
}

test("分離した業務ページは直接開けて、申請と休暇の従業員選択はマイページを挟んでも保たれる", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await createCompany(page);
  await page.getByRole("link", { name: "従業員台帳", exact: true }).click();
  await page.getByRole("button", { name: "＋ 従業員を登録", exact: true }).click();
  const form = page.getByRole("form", { name: "従業員登録" });
  for (const [code, name] of [
    ["E001", "従業員 一郎"],
    ["E002", "従業員 二郎"],
  ]) {
    await form.getByLabel("社員番号").fill(code!);
    await form.getByLabel("氏名", { exact: true }).fill(name!);
    await form.getByLabel("入社日").fill(firstOfMonth());
    await form.getByRole("button", { name: "従業員を登録", exact: true }).click();
    await expect(page.getByRole("button", { name: new RegExp(`${name} ${code}`) })).toBeVisible();
  }
  await page.getByRole("link", { name: "申請・承認", exact: true }).click();
  await page.getByLabel("対象の従業員", { exact: true }).selectOption({ label: "E002　従業員 二郎" });
  const selected = await page.getByLabel("対象の従業員", { exact: true }).inputValue();
  await page.getByRole("link", { name: "休暇管理", exact: true }).click();
  await expect(page.getByLabel("対象の従業員", { exact: true })).toHaveValue(selected);
  await page.getByRole("button", { name: /アカウントメニュー/ }).click();
  await page.getByRole("link", { name: "マイページ", exact: true }).click();
  await page.getByRole("link", { name: "元の画面へ戻る", exact: true }).click();
  await expect(page.getByLabel("対象の従業員", { exact: true })).toHaveValue(selected);
  await page.getByRole("link", { name: "申請・承認", exact: true }).click();
  await expect(page.getByLabel("対象の従業員", { exact: true })).toHaveValue(selected);
  for (const [path, heading] of [
    ["/requests", "申請・承認"],
    ["/leave", "休暇管理"],
    ["/closing", "締め・帳簿・給与出力"],
    ["/members", "利用者の権限"],
  ]) {
    await page.goto(path!);
    await expect(page.getByRole("heading", { name: heading!, exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: heading!, exact: true })).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("休暇管理は雇用条件の未設定を日英で案内し、設定不足とサーバー障害を区別して付与を停止する", async ({ page }) => {
  await createCompany(page);
  await page.getByRole("link", { name: "従業員台帳", exact: true }).click();
  await page.getByRole("button", { name: "＋ 従業員を登録", exact: true }).click();
  const employee = page.getByRole("form", { name: "従業員登録" });
  await employee.getByLabel("社員番号").fill("E001");
  await employee.getByLabel("氏名", { exact: true }).fill("設定前 太郎");
  await employee.getByLabel("入社日").fill("2000-01-01");
  await employee.getByRole("button", { name: "従業員を登録", exact: true }).click();
  await expect(employee.getByRole("status")).toContainText("従業員を登録しました");
  await expect(page.getByRole("button", { name: /設定前 太郎 E001/ })).toBeVisible();
  const response = page.waitForResponse((reply) => /\/api\/attendance\/employees\/[^/]+\/leave\?/.test(reply.url()));
  await page.getByRole("link", { name: "休暇管理", exact: true }).click();
  const failed = await response;
  expect(failed.status()).toBe(409);
  expect((await failed.json()).code).toBe("employment_not_effective");
  await expect(page.getByRole("status").filter({ hasText: "対象日に適用できる雇用条件がありません。" })).toBeVisible();
  await expect(page.getByRole("link", { name: "従業員台帳で雇用条件・勤怠の割り当てを確認" })).toHaveAttribute(
    "href",
    "/employees",
  );
  await expect(page.getByRole("button", { name: "確認して付与", exact: true })).toBeDisabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "アカウントメニュー" }).click();
  await page.getByRole("link", { name: "マイページ", exact: true }).click();
  await page.getByLabel("表示言語").selectOption("en");
  await page.getByRole("link", { name: "Back to previous screen", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "No employment terms apply on that date." })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Check employment terms and attendance assignment in the employee register" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Review and grant", exact: true })).toBeDisabled();
  await page.route("**/api/attendance/employees/*/leave?*", async (route) => {
    await route.fulfill({
      status: 500,
      contentType: "application/problem+json",
      body: JSON.stringify({
        type: new URL("/api/problems/internal_error", route.request().url()).href,
        code: "internal_error",
        status: 500,
      }),
    });
  });
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Could not complete the operation. Please try again later.");
  await expect(
    page.getByRole("link", { name: "Check employment terms and attendance assignment in the employee register" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review and grant", exact: true })).toBeDisabled();
});

test("会社の36協定条件を保存・再表示・版管理し、不正条件と法定上限超過を拒否する @critical", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await createCompany(page);
  await configure(page, "2026-03-01");
  await page.getByRole("link", { name: "設定", exact: true }).click();
  const panel = page.getByRole("group", { name: "36協定の設定", exact: true });
  const registration = panel.getByRole("form", { name: "36協定登録", exact: true });
  await registration.getByLabel("協定の起算日").fill("2026-03-01");
  await registration.getByLabel("届出日", { exact: true }).fill("2026-03-01");
  await registration.getByText("特別条項の上限を登録", { exact: true }).click();
  await registration.getByRole("checkbox", { name: "届出済み協定に特別条項がある" }).check();
  const created = page.waitForResponse(
    (response) => response.url().endsWith("/api/attendance/agreements") && response.request().method() === "POST",
  );
  await registration.getByRole("button", { name: "届出内容を登録" }).click();
  const agreement = (await (await created).json()) as { id: string; workplaceId: string };
  const form = panel.getByRole("form", { name: "36協定の条件設定", exact: true });
  await expect(form).toBeVisible();
  await form.getByLabel("1日の時間外上限（時:分:秒）", { exact: true }).fill("02:00:00");
  await form.getByRole("checkbox", { name: "特別条項に別の日別上限がある" }).check();
  await form.getByLabel("特別条項の1日上限（時:分:秒）").fill("04:00:00");
  await form.getByRole("radio", { name: "従業員を指定する" }).check();
  await form.getByRole("checkbox", { name: /E001.*山田 太郎/ }).check();
  await form.getByRole("checkbox", { name: "協定で法定休日労働を認めている" }).check();
  await form.getByLabel("36協定の1月に働ける法定休日の日数").fill("1");
  await form.getByLabel("法定休日の1日労働上限（時:分:秒）").fill("08:00:00");
  await form.getByLabel("許容時間帯1の開始").fill("09:00:00");
  await form.getByLabel("許容時間帯1の終了").fill("18:00:00");
  await form.getByLabel("協定原本の名称・版・保管先").fill("2026年度36協定・労務保管庫の届出控え");
  await form.getByLabel("条件の登録・変更理由").fill("届出原本に記載された条件を登録");
  await form.getByRole("button", { name: "協定条件を保存" }).click();
  await expect(panel.getByText("条件の第1版を保存しました。", { exact: true })).toBeVisible();
  await page.reload();
  await expect(form.getByLabel("1日の時間外上限（時:分:秒）", { exact: true })).toHaveValue("2:00:00");
  await expect(form.getByLabel("特別条項の1日上限（時:分:秒）")).toHaveValue("4:00:00");
  await expect(form.getByRole("checkbox", { name: /E001.*山田 太郎/ })).toBeChecked();
  await expect(form.getByLabel("許容時間帯1の開始")).toHaveValue("9:00:00");
  await form.getByLabel("1日の時間外上限（時:分:秒）", { exact: true }).fill("01:30:00");
  await form.getByLabel("条件の登録・変更理由").fill("原本照合により入力値を訂正。以前の記録も保持");
  await form.getByRole("button", { name: "協定条件を保存" }).click();
  await expect(panel.getByText("条件の第2版を保存しました。", { exact: true })).toBeVisible();
  await panel.getByText("設定履歴（2件）", { exact: true }).click();
  const v1 = panel
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "条件の第1版", exact: true }) });
  const v2 = panel
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "条件の第2版", exact: true }) });
  await expect(v1).toContainText("1日の時間外：2:00:00");
  await expect(v2).toContainText("1日の時間外：1:30:00");
  const endpoint = `/api/attendance/agreements/${agreement.id}/conditions`;
  const saved = (await (await page.request.get(endpoint)).json()) as { current: { conditions: unknown } };
  const stale = await page.request.post(endpoint, {
    headers: { origin: new URL(page.url()).origin },
    data: {
      expectedVersion: 1,
      conditions: saved.current.conditions,
      reference: "古い画面の保存",
      reason: "同時操作",
    },
  });
  expect(stale.status()).toBe(409);
  const overLaw = await page.request.post("/api/attendance/agreements", {
    headers: { origin: new URL(page.url()).origin },
    data: {
      workplaceId: agreement.workplaceId,
      periodStart: "2027-03-01",
      filedOn: "2026-03-01",
      generalMonthly: 46 * 3600,
      generalAnnual: 360 * 3600,
      special: null,
    },
  });
  expect(overLaw.status()).toBe(400);
  expect(await overLaw.json()).toMatchObject({ code: "agreement_exceeds_law" });
  await form.getByRole("button", { name: "許容時間帯を追加", exact: true }).click();
  await form.getByLabel("許容時間帯2の開始").fill("17:00:00");
  await form.getByLabel("許容時間帯2の終了").fill("19:00:00");
  await form.getByLabel("条件の登録・変更理由").fill("重複した窓は受け付けないことを確認");
  await form.getByRole("button", { name: "協定条件を保存" }).click();
  await expect(form.getByRole("alert")).toContainText("許容時間帯の前後と重なり");
  await expect(panel.getByText("設定履歴（2件）", { exact: true })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("agreement-settings-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("agreement-settings-mobile.png"), fullPage: true });
  await panel.screenshot({ path: testInfo.outputPath("agreement-settings-panel-mobile.png") });
  expect(errors).toEqual([]);
});

test("初期登録から設定・台帳・招待・本人の打刻・日次月次を操作できる @critical", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await createCompany(page);
  await configure(page);
  await page.getByRole("button", { name: "個人情報", exact: true }).click();
  const personal = page.getByRole("form", { name: "個人情報編集" });
  await personal.getByLabel("生年月日").fill("1990-04-01");
  await personal.getByLabel("住所").fill("東京都千代田区");
  await personal.getByRole("button", { name: "保存する", exact: true }).click();
  await expect(personal.getByRole("status")).toContainText("保存しました");
  await page.evaluate(() => localStorage.setItem("kumibase.tenant", "invalid-previous-selection"));
  await page.reload();
  await page.getByRole("button", { name: /山田 太郎 E001/ }).click();
  await page.getByRole("button", { name: "個人情報", exact: true }).click();
  await expect(page.getByLabel("住所", { exact: true })).toHaveValue("東京都千代田区");
  const url = await invite(page),
    memberContext = await browser.newContext({ baseURL: baseURL!, locale: "ja-JP", timezoneId: "Asia/Tokyo" }),
    member = await memberContext.newPage();
  try {
    const privileged: string[] = [];
    member.on("request", (request) => {
      if (/\/api\/(organization|attendance\/work-systems)|\/personnel/.test(request.url()))
        privileged.push(request.url());
    });
    await joinMember(member, url);
    await expect(member.getByRole("link", { name: "設定", exact: true })).toHaveCount(0);
    await member.getByRole("button", { name: "出勤", exact: true }).click();
    await expect(member.getByText("出勤を記録しました。", { exact: false })).toBeVisible();
    await expect(member.getByRole("button", { name: "休憩開始", exact: true })).toBeEnabled();
    await member.getByRole("button", { name: "休憩開始", exact: true }).click();
    await expect(member.getByText("休憩開始を記録しました。", { exact: false })).toBeVisible();
    await expect(member.getByRole("button", { name: "休憩終了", exact: true })).toBeEnabled();
    await member.getByRole("button", { name: "休憩終了", exact: true }).click();
    await expect(member.getByRole("button", { name: "退勤", exact: true })).toBeEnabled();
    await member.getByRole("button", { name: "退勤", exact: true }).click();
    await expect(member.getByText("退勤を記録しました。", { exact: false })).toBeVisible();
    await member.screenshot({ path: testInfo.outputPath("punch-desktop.png"), fullPage: true });
    await member.getByRole("link", { name: "自分の勤怠", exact: true }).click();
    await expect(member.getByRole("table")).toBeVisible();
    await expect(member.getByText("読み込み中…")).toHaveCount(0);
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tokyo",
      month: "numeric",
      day: "numeric",
    }).formatToParts(new Date());
    const dayName = `${Number(parts.find((p) => p.type === "month")!.value)}/${Number(parts.find((p) => p.type === "day")!.value)}(`;
    await member.getByRole("button").filter({ hasText: dayName }).first().click();
    await expect(member.getByRole("dialog")).toBeVisible();
    await expect(member.getByRole("dialog").getByText("実労働", { exact: true })).toBeVisible();
    await member.keyboard.press("Escape");
    await expect(member.getByRole("dialog")).toHaveCount(0);
    expect((await new AxeBuilder({ page: member }).analyze()).violations).toEqual([]);
    await member.setViewportSize({ width: 390, height: 844 });
    await member.screenshot({ path: testInfo.outputPath("attendance-mobile.png"), fullPage: true });
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await member.getByRole("link", { name: "従業員台帳", exact: true }).click();
    await member.getByRole("button", { name: /山田 太郎 E001/ }).click();
    await member.getByRole("button", { name: "雇用条件", exact: true }).click();
    await expect(member.getByText(/東京本社 ／ 正社員/)).toBeVisible();
    await member.getByRole("button", { name: "勤怠の割り当て", exact: true }).click();
    await expect(member.getByText(/通常勤務 9〜18時 ／ 通常付与/)).toBeVisible();
    await expect(member.getByRole("button", { name: "個人情報", exact: true })).toHaveCount(0);
    expect(privileged).toEqual([]);
    await member.getByRole("button", { name: "アカウントメニュー" }).click();
    await member.getByRole("link", { name: "マイページ", exact: true }).click();
    await expect(member).toHaveURL(/\/account$/);
    await expect(member.getByRole("heading", { name: "マイページ", exact: true })).toBeVisible();
    await expect(member.locator("main")).toContainText("member@example.test");
    await expect(member.locator("main")).toContainText("山田 太郎");
    expect(privileged).toEqual([]);
    await member.getByRole("button", { name: "アカウントメニュー" }).click();
    await member.getByRole("button", { name: "ログアウト", exact: true }).click();
    await member.getByLabel("メールアドレス", { exact: true }).fill("member@example.test");
    await member.getByLabel("パスワード", { exact: true }).fill("wrong-password-123456");
    const failedLogin = member.waitForResponse(
      (response) => response.url().endsWith("/api/auth/sign-in/email") && response.status() >= 400,
    );
    await member.getByRole("button", { name: "ログイン", exact: true }).click();
    const rejected = await failedLogin;
    expect(rejected.status()).toBe(401);
    expect(rejected.headers()["content-type"]).toContain("application/problem+json");
    expect(await rejected.json()).toMatchObject({
      status: 401,
      code: "INVALID_EMAIL_OR_PASSWORD",
      type: expect.stringContaining("/api/problems/INVALID_EMAIL_OR_PASSWORD"),
    });
    await expect(member.getByRole("alert")).toContainText("メールアドレスかパスワードが違います。");
    await member.getByLabel("パスワード", { exact: true }).fill(PASSWORD);
    await member.getByRole("button", { name: "ログイン", exact: true }).click();
    await expect(member.getByRole("heading", { name: "打刻", exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await memberContext.close();
  }
});

test("打刻保存後に応答が途切れても、再読み込みと再送で二重登録しない @critical", async ({ page, browser, baseURL }) => {
  await createCompany(page);
  await configure(page);
  const url = await invite(page),
    context = await browser.newContext({ baseURL: baseURL! }),
    member = await context.newPage();
  try {
    await joinMember(member, url);
    let originalBody = "",
      originalKey = "";
    await member.route(
      "**/api/attendance/punches",
      async (route) => {
        originalBody = route.request().postData() ?? "";
        originalKey = route.request().headers()["idempotency-key"] ?? "";
        const committed = await route.fetch();
        expect(committed.status()).toBe(201);
        await route.abort("failed");
      },
      { times: 1 },
    );
    await member.getByRole("button", { name: "出勤", exact: true }).click();
    await expect(member.getByRole("button", { name: "前回の打刻を再送して確認" })).toBeEnabled();
    await member.reload();
    const retry = member.getByRole("button", { name: "前回の打刻を再送して確認" });
    await expect(retry).toBeVisible();
    const outgoing = member.waitForRequest(
      (request) => request.method() === "POST" && request.url().endsWith("/api/attendance/punches"),
    );
    await retry.click();
    const replay = await outgoing;
    expect(replay.postData()).toBe(originalBody);
    expect(replay.headers()["idempotency-key"]).toBe(originalKey);
    await expect(retry).toHaveCount(0);
    await expect(member.getByRole("row")).toHaveCount(2);
    await expect(member.getByText("出勤を記録しました。", { exact: false })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("会社の切り替え後に、前の会社の台帳や遅い応答を表示しない", async ({ page }) => {
  const tenants = [
    { tenantId: "company-a", tenantName: "会社A", roles: ["member"], employeeId: "employee-a" },
    { tenantId: "company-b", tenantName: "会社B", roles: ["member"], employeeId: "employee-b" },
  ];
  let release: (() => void) | undefined;
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  const headers: string[] = [];
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname,
      tenant = route.request().headers()["x-kumibase-tenant"],
      employee =
        tenant === "company-b"
          ? { id: "employee-b", name: "切替先の従業員", employeeCode: "B001" }
          : { id: "employee-a", name: "切替前の従業員", employeeCode: "A001" };
    if (path === "/api/setup") {
      await route.fulfill({ json: { required: false } });
      return;
    }
    if (path === "/api/me") {
      await route.fulfill({ json: { user: { userId: "user", email: "member@example.test" }, memberships: tenants } });
      return;
    }
    if (path === "/api/employees") {
      headers.push(tenant ?? "");
      await route.fulfill({
        json: [{ ...employee, hireDate: "2026-01-01", retireDate: null, nameKana: null, version: 1 }],
      });
      return;
    }
    if (path.endsWith("/context")) {
      if (tenant === "company-a") await delayed;
      await route
        .fulfill({
          json: {
            employeeId: employee.id,
            employeeName: employee.name,
            serverTime: 1796000000,
            currentWorkplaceId: null,
            canPunch: false,
            issues: ["employment"],
            workplaces: [],
            systems: [],
            departments: [],
          },
        })
        .catch(() => {});
      return;
    }
    await route.fulfill({ json: null });
  });
  await page.goto("/employees");
  await page.getByRole("button", { name: /切替前の従業員 A001/ }).click();
  await page.getByLabel("会社", { exact: true }).selectOption("company-b");
  await expect(page.getByRole("button", { name: /切替先の従業員 B001/ })).toBeVisible();
  release?.();
  await expect(page.getByText("切替前の従業員", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /切替先の従業員 B001/ }).click();
  await expect(page.getByRole("heading", { name: "切替先の従業員", exact: true })).toBeVisible();
  expect(headers).toContain("company-a");
  expect(headers).toContain("company-b");
});

test("曜日別固定勤務・未来の暦を設定でき、未対応制度は利用できない", async ({ page }, testInfo) => {
  await createCompany(page);
  await configure(page);
  await page.getByRole("link", { name: "設定", exact: true }).click();
  const system = page.getByRole("form", { name: "勤務制度作成" });
  await expect(system.locator('option[value="flex"]')).toBeDisabled();
  await expect(system.locator('option[value="monthly_variable"]')).toBeDisabled();
  await system.getByLabel("制度名", { exact: true }).fill("金曜短時間勤務");
  await system.getByLabel("曜日によって所定時刻を変える").check();
  await system.locator('[name="day5:end"]').fill("17:00");
  const saved = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/api/attendance/work-systems"),
  );
  await system.getByRole("button", { name: "勤務制度を作成", exact: true }).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const created = await response.json();
  expect(created.entries[0].fixedWeekdays.find((v: { day: number }) => v.day === 5).schedule.end).toBe(17 * 3600);
  await expect(page.getByText("金曜短時間勤務", { exact: true })).toBeVisible();
  // UIだけでなくHTTPでも、計算機能だけ存在する制度を運用に有効化できない。
  const rejected = await page.request.post("/api/attendance/work-systems", {
    data: {
      name: "未対応フレックス",
      effectiveFrom: firstOfMonth(),
      definition: {
        kind: "flex",
        schedule: null,
        flex: { settlementMonths: 1, contractSeconds: null, frameBasis: "statutory" },
      },
    },
    headers: { origin: new URL(page.url()).origin },
  });
  expect(rejected.status()).toBe(400);
  const override = page.getByRole("form", { name: "個別の暦を追加" });
  await override.getByRole("button", { name: "個別の暦を追加", exact: true }).click();
  await expect(page.getByRole("button", { name: /の個別指定を取り消す/ })).toBeVisible();
  await page.getByRole("button", { name: /の個別指定を取り消す/ }).click();
  await expect(page.getByRole("button", { name: /の個別指定を取り消す/ })).toHaveCount(0);
  const next = new Date(firstOfMonth() + "T00:00:00Z");
  next.setUTCMonth(next.getUTCMonth() + 1);
  const future = next.toISOString().slice(0, 10),
    calendar = page.getByRole("form", { name: "休日カレンダー設定" });
  await calendar.getByLabel("適用開始日").fill(future);
  await calendar.getByLabel("国民の祝日を休日にする").uncheck();
  await calendar.getByRole("button", { name: "保存する", exact: true }).click();
  await expect(calendar.getByRole("status")).toContainText("保存しました");
  await page.reload();
  await calendar.getByLabel("適用開始日").fill(future);
  await calendar.getByLabel("国民の祝日を休日にする").check();
  await calendar.getByLabel("同じ開始日の未来版を訂正する理由").fill("開始前に祝日設定の誤入力を訂正");
  const corrected = page.waitForResponse(
    (r) => r.request().method() === "PUT" && r.url().endsWith("/holiday-calendar"),
  );
  await calendar.getByRole("button", { name: "保存する", exact: true }).click();
  expect((await corrected).status()).toBe(200);
  await page.reload();
  await page.getByLabel("訂正・取消しの設定種類").selectOption("holiday_calendar");
  const cancellation = page.getByRole("form", { name: "未来設定取消し" });
  await cancellation.getByLabel("取り消す開始日").selectOption(future);
  await cancellation.getByLabel("取消しの理由").fill("適用前の計画変更により元の暦を継続");
  await cancellation.getByRole("button", { name: "未来版を取消し" }).click();
  await expect(
    page.getByText("取消しできる未来版はありません。最初の版を直す場合は同日訂正を使ってください。", { exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("supported-settings-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: testInfo.outputPath("supported-settings-mobile.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("本人の訂正申請から別担当の承認・休業記録・締め・給与出力・解除まで操作できる @critical", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const first = new Date(firstOfMonth() + "T00:00:00Z");
  first.setUTCMonth(first.getUTCMonth() - 1);
  const start = first.toISOString().slice(0, 10),
    month = start.slice(0, 7);
  const working = new Date(first);
  while ([0, 6].includes(working.getUTCDay())) working.setUTCDate(working.getUTCDate() + 1);
  const date = working.toISOString().slice(0, 10),
    last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1);
  last.setUTCDate(0);
  await createCompany(page);
  await configure(page, start);
  const url = await invite(page),
    context = await browser.newContext({ baseURL: baseURL!, locale: "ja-JP", timezoneId: "Asia/Tokyo" }),
    member = await context.newPage();
  try {
    await joinMember(member, url);
    await member.getByRole("link", { name: "申請・承認", exact: true }).click();
    const form = member.getByRole("form", { name: "勤怠申請" });
    await form.getByLabel("勤務日", { exact: true }).fill(date);
    for (const [kind, time] of [
      ["clock_in", "09:00:00"],
      ["break_start", "12:00:00"],
      ["break_end", "13:00:00"],
      ["clock_out", "18:00:00"],
    ]) {
      await form.getByLabel("打刻の種類").selectOption(kind!);
      await form.getByLabel("正しい日時").fill(date + "T" + time);
      await form.getByLabel("理由", { exact: true }).fill("打刻漏れを勤務記録から確認：" + kind);
      const posted = member.waitForResponse(
        (r) => r.request().method() === "POST" && r.url().endsWith("/api/attendance/requests"),
      );
      await form.getByRole("button", { name: "申請する", exact: true }).click();
      expect((await posted).status()).toBe(200);
      await expect(form.getByRole("button", { name: "申請する", exact: true })).toBeEnabled();
    }
    await page.getByRole("link", { name: "申請・承認", exact: true }).click();
    await expect(page.getByRole("button", { name: "判断を記録", exact: true })).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      const response = page.waitForResponse((r) => r.url().endsWith("/decision") && r.request().method() === "POST");
      await page.getByRole("button", { name: "判断を記録", exact: true }).first().click();
      expect((await response).status()).toBe(200);
      await expect(page.getByRole("button", { name: "判断を記録", exact: true })).toHaveCount(3 - i);
    }
    // それ以外の日は会社都合休業。架空の打刻や年休で不足を埋めない。
    await page.getByRole("link", { name: "休暇管理", exact: true }).click();
    const absence = page.getByRole("form", { name: "休業記録" });
    await absence.getByLabel("休暇・休業の種類").selectOption("company_shutdown");
    await absence.getByLabel("開始日", { exact: true }).fill(start);
    await absence.getByLabel("終了日", { exact: true }).fill(last.toISOString().slice(0, 10));
    // 実勤務日を挟まない2つの区間で記録する。
    const previous = new Date(working);
    previous.setUTCDate(previous.getUTCDate() - 1);
    if (previous >= first) {
      await absence.getByLabel("終了日", { exact: true }).fill(previous.toISOString().slice(0, 10));
      await absence.getByLabel("資格・期間・会社規程を確認した資料").fill("会社カレンダーに基づく休業資料A");
      await absence.getByRole("button", { name: "確認して休業を記録" }).click();
      await expect(absence.getByRole("status")).toContainText("休業を年休とは別に記録しました");
    }
    const following = new Date(working);
    following.setUTCDate(following.getUTCDate() + 1);
    await absence.getByLabel("開始日", { exact: true }).fill(following.toISOString().slice(0, 10));
    await absence.getByLabel("終了日", { exact: true }).fill(last.toISOString().slice(0, 10));
    await absence.getByLabel("資格・期間・会社規程を確認した資料").fill("会社カレンダーに基づく休業資料B");
    const recorded = page.waitForResponse(
      (r) => r.request().method() === "POST" && /employees\/[^/]+\/absences$/.test(r.url()),
    );
    await absence.getByRole("button", { name: "確認して休業を記録" }).click();
    expect((await recorded).status()).toBe(200);
    await page.getByRole("link", { name: "締め・出力", exact: true }).click();
    await page.getByLabel("対象月度").fill(month);
    await page.getByRole("button", { name: "点検して締める" }).click();
    await expect(page.getByText("確定済み（締め連番 1）", { exact: true })).toBeVisible();
    const downloaded = page.waitForEvent("download");
    await page.getByRole("button", { name: "給与CSVをダウンロード" }).click();
    const file = await downloaded;
    expect(file.suggestedFilename()).toBe(`payroll-${month}-v1.csv`);
    await file.saveAs(testInfo.outputPath(file.suggestedFilename()));
    const csv = await readFile(testInfo.outputPath(file.suggestedFilename()), "utf8");
    expect(csv).toContain("kumibase.seconds.v2");
    expect(csv).toContain("28800");
    expect(csv).toContain("company_shutdown");
    await page.screenshot({ path: testInfo.outputPath("closing-desktop.png"), fullPage: true });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("closing-mobile.png"), fullPage: true });
    await page.getByLabel("締め解除の理由").fill("勤務記録の再確認のため");
    await page.getByRole("button", { name: "理由を記録して解除" }).click();
    await expect(page.getByText("未確定", { exact: true })).toBeVisible();
    await expect(page.getByText(/解除 勤務記録の再確認のため/)).toBeVisible();
    await page.getByRole("link", { name: "監査履歴", exact: true }).click();
    await expect(page.getByRole("heading", { name: "監査履歴", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "月次勤怠を確定", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "月次勤怠の確定を解除", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "労務文書と保存", exact: true }).click();
    const template = page.getByRole("form", { name: "通知書ひな形" });
    await template.getByRole("button", { name: "作成用ひな形を表示" }).click();
    await expect(page.getByLabel("記入用のひな形")).toContainText("就業場所");
    const delivery = page.getByRole("form", { name: "通知書交付記録" });
    await delivery.getByLabel("交付したファイルの照合用選択").setInputFiles({
      name: "conditions.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("労働条件通知書の検証用資料"),
    });
    await delivery.getByLabel("交付文書の保管先・文書番号").fill("労働条件通知書 E001 2026初版");
    await delivery.getByLabel("交付日", { exact: true }).fill(start);
    await delivery.getByRole("button", { name: "実際の交付を記録" }).click();
    await expect(delivery.getByRole("status")).toContainText("実際の交付に関する記録を保存しました");
    const receipt = page.getByRole("form", { name: "通知書受領確認" });
    await receipt.getByLabel("受領日", { exact: true }).fill(date);
    await receipt.getByLabel("受領を確認した根拠").fill("本人署名の受領控え");
    await receipt.getByRole("button", { name: "受領確認を記録" }).click();
    await expect(receipt.getByRole("status")).toContainText("受領確認を記録しました");
    const inventory = page.getByRole("form", { name: "帳簿棚卸し" });
    for (const label of ["勤怠記録の最終日", "申請・承認の最終日", "年休管理簿の対象期間の最終日"])
      await inventory.getByLabel(label, { exact: true }).fill(last.toISOString().slice(0, 10));
    await inventory.getByLabel("棚卸しした対象の資料").fill("保管対象の一覧 2026-11");
    await inventory.getByRole("button", { name: "棚卸しを申告" }).click();
    await expect(inventory.getByRole("status")).toContainText("保存対象の棚卸し申告を記録しました");
    const hold = page.getByRole("form", { name: "保存保留", exact: true });
    await hold.getByLabel("保存保留の理由").fill("勤務記録を調査中");
    await hold.getByLabel("保存保留の根拠資料").fill("調査依頼 R001");
    await hold.getByRole("button", { name: "保存を保留する" }).click();
    const release = page.getByRole("form", { name: "保存保留解除" });
    await release.getByLabel("解除する理由").fill("調査完了");
    await release.getByLabel("解除を認める根拠資料").fill("調査結果 R001");
    await release.getByRole("button", { name: "保留解除を記録" }).click();
    await expect(page.getByRole("form", { name: "保存保留解除" })).toHaveCount(0);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("labor-mobile.png"), fullPage: true });
  } finally {
    await context.close();
  }
});

test("時間年休の2時間単位を設定し、1時間申請を拒否して2時間申請だけ受け付ける @critical", async ({
  page,
  browser,
  baseURL,
}) => {
  await createCompany(page);
  await configure(page, "2026-03-01", true);
  await expect(page.getByText("時間年休は2時間単位", { exact: false })).toBeVisible();
  const url = await invite(page);
  const context = await browser.newContext({ baseURL: baseURL!, locale: "ja-JP", timezoneId: "Asia/Tokyo" });
  try {
    const member = await context.newPage();
    await joinMember(member, url);
    await member.getByRole("link", { name: "申請・承認", exact: true }).click();
    const form = member.getByRole("form", { name: "勤怠申請" });
    await form.getByLabel("勤務日", { exact: true }).fill("2026-03-31");
    await form.getByLabel("申請の種類").selectOption("leave");
    await form.getByLabel("取得単位", { exact: true }).selectOption("hours");
    await form.getByLabel("時間単位の場合の時間数").fill("1");
    await form.getByLabel("理由", { exact: true }).fill("協定単位の検証");
    const rejected = member.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/api/attendance/requests"),
    );
    await form.getByRole("button", { name: "申請する", exact: true }).click();
    expect((await rejected).status()).toBe(400);
    await expect(form.getByRole("alert")).toContainText("取得単位に合わせて");
    await form.getByLabel("時間単位の場合の時間数").fill("2");
    const accepted = member.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith("/api/attendance/requests"),
    );
    await form.getByRole("button", { name: "申請する", exact: true }).click();
    expect((await accepted).status()).toBe(200);
    await expect(
      form.getByRole("status").filter({ hasText: "申請しました。承認されると記録に反映されます。" }),
    ).toBeVisible();
    await member.setViewportSize({ width: 390, height: 844 });
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally {
    await context.close();
  }
});
