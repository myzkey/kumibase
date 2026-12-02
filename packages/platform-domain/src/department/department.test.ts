import { describe, expect, it } from "vitest";

import { ValidationError } from "../shared/errors.ts";
import { DepartmentId, DepartmentName, LIMITS, TenantId, Timestamp, Version } from "../shared/values.ts";
import { Department, DepartmentTree } from "./department.ts";

const tenantId = TenantId.of(crypto.randomUUID());
const now = Timestamp.of(100);

function build(names: string[], parentOf: Record<string, string | null>): Map<string, Department> {
  const ids = new Map(names.map((n) => [n, DepartmentId.of(crypto.randomUUID())]));
  return new Map(
    names.map((n) => {
      const p = parentOf[n];
      return [
        n,
        Department.reconstitute({
          id: ids.get(n)!,
          tenantId,
          name: DepartmentName.of(n),
          parentId: p ? ids.get(p)! : null,
          closedAt: null,
          version: Version.initial(),
          createdAt: now,
          updatedAt: now,
        }),
      ];
    }),
  );
}

describe("部署", () => {
  // 本社 ─ 開発部 ─ 開発1課
  //      └ 営業部
  const ds = build(["本社", "開発部", "開発1課", "営業部"], {
    本社: null,
    開発部: "本社",
    開発1課: "開発部",
    営業部: "本社",
  });
  const tree = DepartmentTree.of([...ds.values()]);
  const at = (n: string) => ds.get(n)!;

  it("配下の判定と、部署と配下の範囲", () => {
    expect(tree.isDescendant(at("開発1課").id, at("本社").id)).toBe(true);
    expect(tree.isDescendant(at("本社").id, at("開発1課").id)).toBe(false);
    expect(tree.subtreeOf(at("開発部").id).toSorted()).toEqual(
      [at("開発部").id.value, at("開発1課").id.value].toSorted(),
    );
    expect(tree.depthOf(at("開発1課").id)).toBe(3);
    expect(tree.heightOf(at("本社").id)).toBe(3);
  });

  it("自分自身・自分の配下の下には動かせない(循環しない)", () => {
    expect(() => at("開発部").moveUnder(at("開発1課"), tree, now)).toThrow(ValidationError);
    expect(() => at("開発部").moveUnder(at("開発部"), tree, now)).toThrow(ValidationError);
    at("開発1課").moveUnder(at("営業部"), tree, now);
    expect(at("開発1課").parentId?.equals(at("営業部").id)).toBe(true);
    expect(
      at("開発1課")
        .pullEvents()
        .map((e) => e.type.value),
    ).toEqual(["department.move"]);
  });

  it("DB から読んだ木が循環していれば、木を作る時点で拒否する", () => {
    const loop = build(["A", "B"], { A: "B", B: "A" });
    expect(() => DepartmentTree.of([...loop.values()])).toThrow(ValidationError);
  });

  it("深さは上限まで。上限を超える位置には作れない", () => {
    const names = Array.from({ length: LIMITS.departmentDepth.max }, (_, i) => `L${i}`);
    const chain = build(names, Object.fromEntries(names.map((n, i) => [n, i === 0 ? null : names[i - 1]!])));
    const t = DepartmentTree.of([...chain.values()]);
    const deepest = chain.get(names.at(-1)!)!;
    expect(t.depthOf(deepest.id)).toBe(LIMITS.departmentDepth.max);
    expect(() =>
      Department.create({
        id: DepartmentId.of(crypto.randomUUID()),
        tenantId,
        name: DepartmentName.of("深すぎる"),
        parent: deepest,
        tree: t,
        now,
      }),
    ).toThrow(ValidationError);
  });

  it("配下に廃止していない部署があれば廃止できず、廃止した部署は変更できない", () => {
    const fresh = build(["親", "子"], { 親: null, 子: "親" });
    const t = DepartmentTree.of([...fresh.values()]);
    expect(() => fresh.get("親")!.close(t, now)).toThrow(ValidationError);
    fresh.get("子")!.close(t, now);
    expect(() => fresh.get("子")!.rename(DepartmentName.of("改名"), now)).toThrow(ValidationError);
    fresh.get("親")!.close(DepartmentTree.of([...fresh.values()]), now);
    expect(fresh.get("親")!.isOpen).toBe(false);
  });
});
