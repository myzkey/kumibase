import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { messagesJa } from "../../apps/kumibase/src/i18n/messages-ja.ts";

const root = new URL("../../", import.meta.url).pathname;
const japanese = /[ぁ-んァ-ヶ一-龠]/u;
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );
describe("bilingual source coverage", () => {
  it("routes every authored Japanese UI literal through a known translation key", () => {
    const failures: string[] = [];
    for (const file of files(join(root, "apps/kumibase/src/client")).filter(
      (path) => /\.tsx?$/.test(path) && !path.endsWith(".test.ts"),
    )) {
      const source = ts.createSourceFile(
        file,
        readFileSync(file, "utf8"),
        ts.ScriptTarget.Latest,
        true,
        file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      );
      function visit(node: ts.Node) {
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isJsxText(node)) {
          if (japanese.test(node.text)) {
            const parent = node.parent;
            const isKey =
              ts.isCallExpression(parent) &&
              ts.isIdentifier(parent.expression) &&
              parent.expression.text === "t" &&
              parent.arguments[0] === node;
            const documentTitle = file.endsWith("/i18n.ts") && node.text === "kumibase — 勤怠と労務";
            if (isKey) {
              let scope: ts.Node | undefined = parent.parent;
              while (scope && !ts.isFunctionLike(scope) && !ts.isSourceFile(scope)) scope = scope.parent;
              if (!scope || ts.isSourceFile(scope))
                failures.push(`${file}: translation frozen at module load: ${node.text}`);
              if (!Object.hasOwn(messagesJa, node.text)) failures.push(`${file}: missing ${node.text}`);
            } else if (!documentTitle) failures.push(`${file}: untranslated ${node.text}`);
          }
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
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
    expect(pages(jaRoot).length).toBe(24);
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
