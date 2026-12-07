import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { auditMessagesJa } from "../../apps/kumibase/src/i18n/audit-messages-ja.ts";
import { auditActions, translationViolations } from "./source-checks.ts";

const root = new URL("../../", import.meta.url).pathname;
const japanese = /[ぁ-んァ-ヶ一-龠]/u;
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );
describe("bilingual source coverage", () => {
  it("provides labels for emitted audit actions, including actions assembled from defined event kinds", () => {
    const actions = new Set([
      "closing.close",
      "closing.reopen",
      "labor_record.delivery",
      "labor_record.receipt",
      "labor_record.inventory",
      "labor_record.hold",
      "labor_record.release",
    ]);
    for (const folder of ["platform-domain", "attendance-domain", "platform-application", "attendance-application"]) {
      for (const file of files(join(root, "packages", folder, "src")).filter(
        (path) => path.endsWith(".ts") && !path.endsWith(".test.ts") && !path.includes("/testing/"),
      )) {
        for (const action of auditActions(file, readFileSync(file, "utf8"))) actions.add(action);
      }
    }
    for (const action of actions) expect(Object.hasOwn(auditMessagesJa, `audit.action.${action}`), action).toBe(true);
  });
  it("routes every authored Japanese UI literal through a known translation key", () => {
    const failures: string[] = [];
    for (const file of files(join(root, "apps/kumibase/src/client")).filter(
      (path) => /\.tsx?$/.test(path) && !path.endsWith(".test.ts"),
    )) {
      failures.push(...translationViolations(file, readFileSync(file, "utf8")));
    }
    expect(failures).toEqual([]);
  });
  it("keeps every support page and primary source available in both languages", () => {
    const docs = join(root, "apps/support/docs"),
      jaRoot = join(docs, "ja"),
      enRoot = join(docs, "en");
    const pages = (dir: string) =>
      files(dir)
        .filter((file) => /\.mdx?$/.test(file))
        .map((file) => file.slice(dir.length + 1))
        .toSorted((a, b) => a.localeCompare(b));
    expect(pages(enRoot)).toEqual(pages(jaRoot));
    expect(pages(jaRoot).length).toBe(25);
    const urls = (body: string) => [...body.matchAll(/\]\((https:\/\/[^)]+)\)/g)].map((match) => match[1]);
    for (const page of pages(jaRoot)) {
      const ja = readFileSync(join(jaRoot, page), "utf8"),
        en = readFileSync(join(enRoot, page), "utf8");
      expect(en, page).toMatch(/title: .+/);
      expect(en, page).toMatch(/description: .+/);
      expect(en, page).not.toMatch(japanese);
      for (const url of urls(ja)) expect(urls(en), `${page}: ${url}`).toContain(url);
    }
  });
});
