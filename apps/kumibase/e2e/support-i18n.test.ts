import { spawn } from "node:child_process";
import { readdir } from "node:fs/promises";
import { join } from "node:path";

import { test as base, expect } from "@playwright/test";

// Run pnpm docs:build before this suite, just as the app suite needs an app build.
const support = join(import.meta.dirname, "../../support");
const deployedURL = process.env.SUPPORT_URL?.replace(/\/$/, "");
const basePath = (deployedURL ? new URL(deployedURL).pathname : (process.env.SUPPORT_BASE_PATH ?? "/")).replace(
  /\/$/,
  "",
);
const test = base.extend<{ supportURL: string }>({
  // oxlint-disable-next-line no-empty-pattern -- Playwright parses fixture dependencies from destructuring.
  supportURL: async ({}, use, testInfo) => {
    if (deployedURL) {
      await use(deployedURL);
      return;
    }
    const port = 18590 + testInfo.workerIndex,
      url = `http://127.0.0.1:${port}`;
    const server = spawn(
      process.execPath,
      ["node_modules/@rspress/core/bin/rspress.js", "preview", "--host", "127.0.0.1", "--port", String(port)],
      {
        cwd: support,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let logs = "";
    server.stdout.on("data", (chunk) => {
      logs += String(chunk);
    });
    server.stderr.on("data", (chunk) => {
      logs += String(chunk);
    });
    try {
      await expect
        .poll(
          async () => {
            if (server.exitCode !== null) throw new Error(logs);
            try {
              return (await fetch(url + basePath + "/")).status;
            } catch {
              return 0;
            }
          },
          { timeout: 15_000 },
        )
        .toBe(200);
      await use(url + basePath);
    } finally {
      const exited = new Promise<void>((resolve) => {
        if (server.exitCode !== null) resolve();
        else server.once("exit", () => resolve());
      });
      server.kill("SIGTERM");
      await exited;
    }
  },
});

test("all support pages preserve Japanese URLs and serve complete English HTML", async ({ request, supportURL }) => {
  const pages = await readdir(join(support, "docs/ja"), { recursive: true });
  for (const page of pages.filter((path) => /\.mdx?$/.test(path))) {
    const route = page.replace(/(?:^|\/)index\.mdx?$/, "/").replace(/\.mdx?$/, "");
    for (const language of ["ja", "en"] as const) {
      const path = (language === "en" ? "/en/" : "/") + route.replace(/^\//, "");
      const response = await request.get(supportURL + path);
      expect(response.status(), path).toBe(200);
      expect(await response.text(), path).toContain(`<html lang="${language}">`);
      expect(await response.text(), path).not.toContain("rspress-visited");
    }
  }
  const icon = await request.get(supportURL + "/icon.svg");
  expect(icon.status()).toBe(200);
  expect(icon.headers()["content-type"]).toContain("image/svg+xml");
  const specification = await request.get(supportURL + "/openapi.json");
  expect(specification.status()).toBe(200);
  expect(await specification.json()).toMatchObject({ openapi: "3.1.0" });
  const notFound = await request.get(supportURL + "/404.html");
  expect(notFound.status()).toBe(200);
  expect(await notFound.text()).toContain("<html");
});

test("support language switch keeps the page, English navigation/search stay English and mobile fits", async ({
  page,
  supportURL,
}) => {
  const errors: string[] = [];
  const failedAssets: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    if (response.url().startsWith(supportURL + "/") && response.status() >= 400)
      failedAssets.push(new URL(response.url()).pathname);
  });
  await page.goto(supportURL + "/en/guide/setup");
  await expect(page).toHaveURL(/\/en\/guide\/setup$/);
  await expect(page).toHaveTitle("Initial setup - Kumibase Support");
  await expect(page.getByRole("heading", { name: "Initial setup", exact: true })).toBeVisible();
  await expect(page.locator("header").getByRole("link", { name: "Features & guides" })).toHaveAttribute(
    "href",
    basePath + "/en/guide/features",
  );
  await page.locator("header button").filter({ hasText: "English" }).hover();
  await page.locator("header .rp-nav-screen-langs").click();
  await page.locator("header").getByRole("link", { name: "日本語", exact: true }).first().click();
  await expect(page).toHaveURL(/\/guide\/setup$/);
  await expect(page.getByRole("heading", { name: "初期設定の手順", exact: true })).toBeVisible();
  await page.locator("header button").filter({ hasText: "日本語" }).hover();
  await page.locator("header .rp-nav-screen-langs").click();
  await page.locator("header").getByRole("link", { name: "English", exact: true }).first().click();
  await expect(page).toHaveURL(/\/en\/guide\/setup$/);
  await page.getByRole("button", { name: /^Search/ }).click();
  await page.getByLabel("SearchPanelInput").fill("payroll");
  const results = page.locator(".rp-search-panel__results a");
  await expect(results.first()).toBeVisible();
  for (const href of await results.evaluateAll((links) => links.map((link) => link.getAttribute("href"))))
    expect(href).toContain("/en/");
  await page.keyboard.press("Escape");
  await page.goto(supportURL + "/en/legal/overtime");
  await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName(
    "Article 36 agreements and overtime limits",
  );
  await expect(page.getByRole("link", { name: "MHLW proper agreement guidance (PDF)" })).toHaveAttribute(
    "href",
    "https://www.mhlw.go.jp/content/001202904.pdf",
  );
  await page.screenshot({ path: "../../docs/reviews/attendance/evidence/i18n-support-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(supportURL + "/en/guide/language");
  await expect(page.getByRole("heading", { level: 1 })).toHaveAccessibleName("Language settings");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "../../docs/reviews/attendance/evidence/i18n-support-mobile.png", fullPage: true });
  expect(errors).toEqual([]);
  expect(failedAssets).toEqual([]);
});

test("usage screenshots load in both languages under the deployment base and fit mobile", async ({
  page,
  supportURL,
}) => {
  for (const language of ["ja", "en"] as const) {
    const prefix = language === "ja" ? "" : "/en";
    for (const guide of ["setup", "settings", "punch", "requests", "leave", "closing-payroll", "language"]) {
      await page.goto(`${supportURL}${prefix}/guide/${guide}`);
      const images = page.locator('.rspress-doc img[src*="/screenshots/"]');
      expect(await images.count(), `${language}/${guide} screenshots`).toBeGreaterThan(0);
      for (const screenshot of await images.all()) {
        await expect(screenshot).toHaveAttribute(
          "src",
          new RegExp(`${basePath}/screenshots/${language}/[a-z-]+\\.png$`),
        );
        expect((await screenshot.getAttribute("alt"))?.length).toBeGreaterThan(10);
        await screenshot.scrollIntoViewIfNeeded();
        await expect
          .poll(() =>
            screenshot.evaluate(
              (image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0,
            ),
          )
          .toBe(true);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    for (const guide of ["punch", "language"]) {
      await page.goto(`${supportURL}${prefix}/guide/${guide}`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      for (const screenshot of await page.locator('.rspress-doc img[src*="/screenshots/"]').all()) {
        await screenshot.scrollIntoViewIfNeeded();
        const box = await screenshot.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeLessThanOrEqual(390);
      }
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
});
