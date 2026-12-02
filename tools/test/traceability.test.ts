import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * 法令要件のテスト契約(contracts/labor-law.json の LL-x.y)とテストの対応を検査する。
 *
 * - 状態が「実装」「実装(根拠は二次資料)」「制約」の要件には、テスト名に ID を含むテストが1件以上必要
 * - テストが参照する ID は契約に存在しなければならない
 * - 「未対応」の要件にはテストを求めない
 */
const ROOT = join(import.meta.dirname, "..", "..");

type Requirement = {
  id: string;
  status: "implemented" | "constraint" | "unsupported";
};

function readRequirements(): Requirement[] {
  const contract = JSON.parse(
    readFileSync(join(import.meta.dirname, "contracts", "labor-law.json"), "utf8"),
  ) as Requirement[];
  if (
    !Array.isArray(contract) ||
    contract.some(
      (item) => !/^LL-\d+\.\d+$/.test(item.id) || !["implemented", "constraint", "unsupported"].includes(item.status),
    )
  )
    throw new Error("invalid labor-law test contract");
  return contract;
}

function testFiles(dir: string): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    if (n === "node_modules" || n === "references" || n.startsWith(".")) continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...testFiles(p));
    else if (p.endsWith(".test.ts")) out.push(p);
  }
  return out;
}

function referencedIds(): Map<string, number> {
  const counts = new Map<string, number>();
  for (const file of testFiles(ROOT)) {
    if (file.endsWith("traceability.test.ts")) continue;
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/\bit\(\s*"((?:\[LL-\d+\.\d+\]\s*)+)/g)) {
      for (const id of m[1]!.matchAll(/LL-\d+\.\d+/g)) counts.set(id[0], (counts.get(id[0]) ?? 0) + 1);
    }
  }
  return counts;
}

describe("法令の要件とテストの対応", () => {
  const requirements = readRequirements();
  const refs = referencedIds();

  it("要件の ID が重複していない", () => {
    const ids = requirements.map((r) => r.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    expect(ids.length).toBeGreaterThan(40);
  });

  it("実装・制約の要件にはテストがある", () => {
    const missing = requirements.filter((r) => r.status !== "unsupported" && !refs.has(r.id)).map((r) => r.id);
    expect(missing).toEqual([]);
  });

  it("テストが参照する ID は契約に存在する", () => {
    const known = new Set(requirements.map((r) => r.id));
    expect([...refs.keys()].filter((id) => !known.has(id))).toEqual([]);
  });
});
