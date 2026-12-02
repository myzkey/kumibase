import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

type ModelMapping = {
  name: string;
  kind: "business" | "table";
  owner: string;
  implementation: string[];
  tests: string[];
};
type CoverageContract = {
  requiredTables: string[];
  requiredBusinessAreas: string[];
  mappings: ModelMapping[];
};

const root = join(import.meta.dirname, "../..");
const contract = JSON.parse(
  readFileSync(join(import.meta.dirname, "contracts/model-coverage.json"), "utf8"),
) as CoverageContract;

describe("業務要件・テーブル契約とモデルの対応", () => {
  it("要求されたテーブルの所有モデルと、対応の重複・未分類を検出する", () => {
    const tables = contract.mappings.filter((row) => row.kind === "table");
    const names = tables.map((row) => row.name);
    expect(contract.requiredTables.length).toBeGreaterThan(30);
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
    expect(contract.requiredTables.filter((name) => !names.includes(name))).toEqual([]);
    for (const row of tables) expect(["ドメイン", "外部管理", "技術記録"]).toContain(row.owner);
  });

  it("要求された全業務領域をモデルと検証へ対応させる", () => {
    const mapped = contract.mappings.filter((row) => row.kind === "business").map((row) => row.name);
    expect(contract.requiredBusinessAreas.length).toBe(10);
    expect(contract.requiredBusinessAreas.filter((name) => !mapped.includes(name))).toEqual([]);
    for (const name of ["権限と範囲", "保存と消去", "監査と通知", "取得確保義務"]) expect(mapped).toContain(name);
  });

  it("各対応先に実装と検証が存在する", () => {
    expect(contract.mappings.length).toBeGreaterThan(40);
    for (const row of contract.mappings) {
      expect(row.implementation.length, row.name).toBeGreaterThan(0);
      expect(row.tests.length, row.name).toBeGreaterThan(0);
      for (const path of [...row.implementation, ...row.tests]) expect(existsSync(join(root, path)), path).toBe(true);
      expect(
        row.tests.every((path) => path.endsWith(".test.ts")),
        row.name,
      ).toBe(true);
    }
  });
});
