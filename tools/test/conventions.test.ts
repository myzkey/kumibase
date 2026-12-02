import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * コードの規約の検査。
 *
 * - データの形は type で書く。interface は、メソッドを持つ契約(差し替える実装のポート)にだけ使う
 */
const ROOT = join(import.meta.dirname, "..", "..");

function tsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n.startsWith(".")) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...tsFiles(p));
    else if (/\.tsx?$/.test(n) && !n.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

const roots = ["packages", "apps", "tools"].flatMap((d) => {
  try {
    return tsFiles(join(ROOT, d));
  } catch {
    return [];
  }
});

/** メソッドの宣言(`name(...)`・`name?(...)`・`name<T>(...)`)を含まない interface を探す */
function dataInterfaces(file: string): string[] {
  const text = readFileSync(file, "utf8");
  const found: string[] = [];
  for (const m of text.matchAll(/^(?:export\s+)?interface\s+(\w+)[^{]*\{([\s\S]*?)^\}/gm)) {
    const body = m[2]!;
    if (!/^\s+(?:readonly\s+)?\w+\??\s*(?:<[^>]*>)?\s*\(/m.test(body)) found.push(`${relative(ROOT, file)}: ${m[1]}`);
  }
  return found;
}

describe("コードの規約", () => {
  it("データの形は type で書き、interface はメソッドを持つ契約にだけ使う", () => {
    expect(roots.length).toBeGreaterThan(10);
    expect(roots.flatMap(dataInterfaces)).toEqual([]);
  });
});
