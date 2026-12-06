import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { compareJson } from "../i18n/json-comparison.ts";

describe("JSON and translation comparison", () => {
  it("ignores object order while preserving types, values and array order", () => {
    expect(compareJson({ a: 1, b: { c: "text" } }, { b: { c: "text" }, a: 1 }, { values: true })).toEqual([]);
    expect(compareJson([1, 2], [2, 1], { values: true })).toEqual([
      { path: "$/0", reason: "value" },
      { path: "$/1", reason: "value" },
    ]);
    expect(compareJson({ a: 1 }, { a: "1" })).toEqual([{ path: "$/a", reason: "type" }]);
  });
  it("reports nested missing and extra keys, array length and escaped paths", () => {
    expect(compareJson({ nested: { "a/b~": true }, items: [1] }, { nested: { other: true }, items: [] })).toEqual([
      { path: "$/items", reason: "length" },
      { path: "$/nested/a~1b~0", reason: "missing" },
      { path: "$/nested/other", reason: "extra" },
    ]);
    expect(compareJson({ a: null }, { a: {} })).toEqual([{ path: "$/a", reason: "type" }]);
  });
  it("permits translated text but detects empty entries and missing interpolation variables", () => {
    expect(
      compareJson({ greeting: "こんにちは {{name}}" }, { greeting: "Hello {{name}}" }, { translations: true }),
    ).toEqual([]);
    expect(compareJson({ greeting: "{{name}}" }, { greeting: "Hello" }, { translations: true })).toEqual([
      { path: "$/greeting", reason: "placeholders" },
    ]);
    expect(compareJson({ greeting: "日本語" }, { greeting: "  " }, { translations: true })).toEqual([
      { path: "$/greeting", reason: "empty" },
    ]);
  });
  it("compares prototype-like keys as ordinary own JSON properties", () => {
    const left: unknown = JSON.parse('{"__proto__":"one","constructor":"two"}');
    const right: unknown = JSON.parse('{"constructor":"two","__proto__":"one"}');
    expect(compareJson(left, right, { values: true })).toEqual([]);
  });
  it("provides independent CLI exit codes, machine output and keys-only comparison", () => {
    const script = join(import.meta.dirname, "../i18n/lint-catalogues.ts");
    const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
    const dir = mkdtempSync(join(tmpdir(), "kumibase-json-comparison-"));
    try {
      const left = join(dir, "left.json"),
        right = join(dir, "right.json");
      writeFileSync(left, '{"message":"秘密の原文"}');
      writeFileSync(right, '{"message":"English"}');
      const unequal = run(left, right, "--json");
      expect(unequal.status).toBe(1);
      expect(unequal.stdout).toContain('"reason": "value"');
      expect(unequal.stdout).not.toContain("秘密の原文");
      expect(run(left, right, "--keys").status).toBe(0);
      expect(run(left, right, "--keys", "--values").status).toBe(2);
      writeFileSync(right, "{bad");
      expect(run(left, right).status).toBe(2);
      const project = run("--json");
      expect(project.status).toBe(0);
      expect(project.stdout).toContain('"ok": true');
      expect(project.stdout).toContain('"name": "api-errors"');
      expect(project.stdout).toContain('"name": "mcp"');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
