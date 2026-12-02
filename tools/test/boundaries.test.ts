import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * 依存の向きを機械的に守るためのテスト(ADR-0001・0014)。オニオンアーキテクチャの層を守る。
 *
 * モノレポは apps/ と packages/ の2つに分ける。packages/ の中の層は、各 package.json の
 * "kumibase": { "layer": ..., "module": ... } で宣言する。module は業務(platform・attendance など)。
 *
 * | layer        | 依存してよい層                                                    |
 * | kernel       | kernel                                                            |
 * | domain       | kernel、domain(同じ業務か platform)                              |
 * | application  | kernel、domain・application(同じ業務か platform)                 |
 * | jurisdiction | kernel、domain(規則のポートを実装するため)                       |
 * | adapter      | kernel、domain、application、jurisdiction、adapter(インフラ層)   |
 * | app          | すべて(プレゼンテーション層・組み立て)                           |
 * | poc          | 検査しない                                                        |
 *
 * DB ドライバ・ORM・認証ライブラリ・HTTP フレームワークを直接使えるのは adapter・app・poc だけ。
 *
 * テスト(*.test.ts)と、その補助(test-helpers.ts など)は検査しない。テストは実装の隣に置き(コロケーション)、
 * 日本の法令の実装など、製品のコードからは使えないものを devDependencies で使ってよい。
 */
type Layer = "kernel" | "domain" | "application" | "jurisdiction" | "adapter" | "app" | "poc";

const ROOT = join(import.meta.dirname, "..", "..");

type Pkg = {
  dir: string;
  name: string;
  layer: Layer;
  module: string | undefined;
  dependencies: string[];
};

function readPackages(group: "packages" | "apps"): Pkg[] {
  let entries: string[] = [];
  try {
    entries = readdirSync(join(ROOT, group));
  } catch {
    return [];
  }
  return entries
    .map((n) => join(ROOT, group, n))
    .filter((d) => {
      try {
        return statSync(join(d, "package.json")).isFile();
      } catch {
        return false;
      }
    })
    .map((dir) => {
      const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
        name: string;
        dependencies?: Record<string, string>;
        kumibase?: { layer?: Layer; module?: string };
      };
      const layer = group === "apps" ? "app" : pkg.kumibase?.layer;
      if (!layer) throw new Error(`${pkg.name}: package.json に kumibase.layer がない`);
      return {
        dir,
        name: pkg.name,
        layer,
        module: pkg.kumibase?.module,
        dependencies: Object.keys(pkg.dependencies ?? {}),
      };
    });
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      if (n === "node_modules") continue;
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      // テストとテスト用の補助は対象外(devDependencies で法域の実装などを使ってよい)
      else if (/\.tsx?$/.test(p) && !/\.test\.tsx?$|\/test-(helpers|setup|harness)\.ts$/.test(p)) out.push(p);
    }
  };
  try {
    walk(join(dir, "src"));
  } catch {
    // src が無いパッケージ
  }
  return out;
}

function importsOf(file: string): string[] {
  const text = readFileSync(file, "utf8");
  return [...text.matchAll(/(?:import|export)[^'"]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)].map(
    (m) => (m[1] ?? m[2])!,
  );
}

const packageOf = (spec: string) =>
  spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]!;

const ALLOWED: Record<Exclude<Layer, "poc" | "app">, Layer[]> = {
  kernel: ["kernel"],
  domain: ["kernel", "domain"],
  application: ["kernel", "domain", "application"],
  jurisdiction: ["kernel", "domain"],
  adapter: ["kernel", "domain", "application", "jurisdiction", "adapter"],
};

/** 業務をまたぐ依存は、共通基盤(platform)へのものだけを許す */
const SAME_MODULE_LAYERS: ReadonlySet<Layer> = new Set(["domain", "application"]);

/** 内側の層が直接使ってはいけない外部ライブラリ */
const INFRASTRUCTURE = [
  /^drizzle-orm/,
  /^pg$/,
  /^better-sqlite3$/,
  /^@libsql\//,
  /^@electric-sql\//,
  /^node:sqlite$/,
  /^postgres$/,
  /^better-auth/,
  /^@better-auth\//,
  /^nodemailer$/,
  /^hono/,
  /^miniflare$/,
];

const all = [...readPackages("packages"), ...readPackages("apps")];
const byName = new Map(all.map((p) => [p.name, p]));

function violations(pkg: Pkg): string[] {
  if (pkg.layer === "poc" || pkg.layer === "app") return [];
  const allowed = ALLOWED[pkg.layer];
  const found: string[] = [];
  const check = (dep: string, where: string) => {
    const target = byName.get(dep);
    if (target) {
      if (target.layer === "app" || target.layer === "poc")
        found.push(`${where} -> ${dep}(${target.layer} には依存できない)`);
      else if (!allowed.includes(target.layer))
        found.push(`${where} -> ${dep}(${pkg.layer} から ${target.layer} へは依存できない)`);
      else if (
        SAME_MODULE_LAYERS.has(pkg.layer) &&
        SAME_MODULE_LAYERS.has(target.layer) &&
        target.module !== pkg.module &&
        target.module !== "platform"
      )
        found.push(`${where} -> ${dep}(業務同士は直接依存できない。共通基盤を通す)`);
      return;
    }
    if (pkg.layer !== "adapter" && INFRASTRUCTURE.some((re) => re.test(dep)))
      found.push(`${where} -> ${dep}(基盤のライブラリはインフラ層・アプリでだけ使う)`);
  };
  for (const dep of pkg.dependencies) check(dep, `${pkg.name}(package.json)`);
  for (const file of sourceFiles(pkg.dir))
    for (const spec of importsOf(file)) if (!spec.startsWith(".")) check(packageOf(spec), relative(ROOT, file));
  return found;
}

describe("依存の境界", () => {
  it("トップレベルは apps と packages だけにパッケージを置く", () => {
    const dirs = readdirSync(ROOT).filter((n) => {
      try {
        return (
          statSync(join(ROOT, n)).isDirectory() && !n.startsWith(".") && !["node_modules", "references"].includes(n)
        );
      } catch {
        return false;
      }
    });
    for (const d of dirs) {
      if (["apps", "packages"].includes(d)) continue;
      const hasPackages = readdirSync(join(ROOT, d)).some((n) => {
        try {
          return statSync(join(ROOT, d, n, "package.json")).isFile();
        } catch {
          return false;
        }
      });
      expect(hasPackages, `${d}/ にパッケージがある`).toBe(false);
    }
  });

  it("すべてのパッケージが層を宣言している", () => {
    expect(all.length).toBeGreaterThanOrEqual(5);
    for (const p of all)
      expect(["kernel", "domain", "application", "jurisdiction", "adapter", "app", "poc"]).toContain(p.layer);
  });

  it.each(all.filter((p) => p.layer !== "poc" && p.layer !== "app").map((p) => [p.name, p] as const))(
    "%s は依存の規則を守っている",
    (_name, pkg) => {
      expect(violations(pkg)).toEqual([]);
    },
  );
});
