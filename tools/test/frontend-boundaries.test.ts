import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { frontendImports, frontendViolations } from "./frontend-boundaries.ts";

const root = join(import.meta.dirname, "../../apps/kumibase/src/client");
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : /\.(tsx?|css)$/.test(path) ? [path] : [];
  });
}
const moduleGraph = (...entries: [string, string][]) => new Map(entries);

describe("frontend Feature-Sliced Design boundaries", () => {
  it("keeps all frontend source and public APIs in the dependency graph", () => {
    const files = new Map(sourceFiles(root).map((file) => [relative(root, file), readFileSync(file, "utf8")]));
    expect(files.size).toBeGreaterThan(80);
    expect(frontendViolations(files)).toEqual([]);
  });
  it("recognises value/type imports, re-exports, side effects, lazy imports and require", () => {
    expect(
      frontendImports(
        "screen.ts",
        `
      import type { T } from './type.ts';
      import './styles.css';
      export { value } from './value.ts';
      export * from './public.ts';
      const lazy = () => import('./lazy.ts');
      const legacy = require('./legacy.ts');
      type Shape = import('./shape.ts').Shape;
    `,
      ),
    ).toEqual(["./type.ts", "./styles.css", "./value.ts", "./public.ts", "./lazy.ts", "./legacy.ts", "./shape.ts"]);
  });
  it("allows downward public imports and local private imports", () => {
    expect(
      frontendViolations(
        moduleGraph(
          ["pages/punch/index.ts", "export { Screen } from './ui/screen.ts';"],
          ["pages/punch/ui/screen.ts", "import { api } from '../../../shared/api/index.ts'; import './local.ts';"],
          ["pages/punch/ui/local.ts", "export const local = 1;"],
          ["shared/api/index.ts", "export const api = 1;"],
        ),
      ),
    ).toEqual([]);
  });
  it.each([
    ["features/retry/index.ts", "../../pages/punch/index.ts", "upward dependency"],
    ["pages/leave/index.ts", "../punch/index.ts", "sibling slice dependency"],
    ["pages/leave/index.ts", "../../shared/api/api.ts", "private module import"],
    ["shared/api/index.ts", "../../../../api/app.ts", "server implementation import"],
    ["shared/api/index.ts", "./missing.ts", "unresolved import"],
    ["shared/api/api.ts", "./index.ts", "self barrel import"],
    ["shared/api/index.ts", "node:fs", "unsupported frontend import"],
  ])("rejects invalid dependency %s -> %s", (file, spec, reason) => {
    const files = moduleGraph(
      ["pages/punch/index.ts", "export const Screen = 1;"],
      ["shared/api/index.ts", "export const api = 1;"],
      ["shared/api/api.ts", "export const api = 1;"],
    );
    files.set(file, `export * from '${spec}';`);
    expect(frontendViolations(files).some((failure) => failure.includes(reason))).toBe(true);
  });
  it("detects cycles within Shared even when both sides use public APIs", () => {
    const failures = frontendViolations(
      moduleGraph(
        ["shared/api/index.ts", "export * from '../ui/index.ts';"],
        ["shared/ui/index.ts", "export * from '../api/index.ts';"],
      ),
    );
    expect(failures.some((failure) => failure.startsWith("circular dependency"))).toBe(true);
  });
  it("rejects missing public APIs and unstructured source", () => {
    expect(frontendViolations(moduleGraph(["pages/leave/ui/screen.ts", ""]))).toContain(
      "pages/leave: missing public API",
    );
    expect(frontendViolations(moduleGraph(["screen.ts", ""]))).toContain(
      "screen.ts: invalid layer/slice/segment structure",
    );
  });
  it("does not silently ignore invalid syntax or uncheckable dynamic imports", () => {
    expect(() => frontendImports("bad.ts", "import {")).toThrow("bad.ts");
    expect(() => frontendImports("bad.ts", "import(variable)")).toThrow("literal path");
  });
});
