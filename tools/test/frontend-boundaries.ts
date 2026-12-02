import { posix } from "node:path";

import { parseSync, Visitor } from "oxc-parser";

const layers = ["app", "pages", "widgets", "features", "entities", "shared"];
const segments = new Set(["ui", "api", "model", "lib", "config"]);
const commonContracts = new Set([
  "/i18n/locale.ts",
  "/i18n/messages-ja.ts",
  "/i18n/messages-en.ts",
  "/i18n/audit-messages-ja.ts",
  "/i18n/translation-contract.ts",
  "/api/problem-messages.ts",
  "/api/problem-messages-en.ts",
]);

function unit(file: string): string {
  const [layer, segment] = file.split("/");
  return file
    .split("/")
    .slice(0, layer === "shared" && segment === "lib" ? 3 : 2)
    .join("/");
}

/** Parse imports, re-exports and lazy imports so syntax changes cannot bypass the boundary check. */
export function frontendImports(file: string, code: string): string[] {
  if (file.endsWith(".css")) return [...code.matchAll(/@import\s+["']([^"']+)["']/g)].map((match) => match[1]!);
  const parsed = parseSync(file, code);
  if (parsed.errors.length) throw new Error(`${file}: ${parsed.errors.map((error) => error.message).join("; ")}`);
  const imports: string[] = [];
  new Visitor({
    ImportDeclaration(node) {
      imports.push(node.source.value);
    },
    ExportNamedDeclaration(node) {
      if (node.source) imports.push(node.source.value);
    },
    ExportAllDeclaration(node) {
      imports.push(node.source.value);
    },
    ImportExpression(node) {
      if (node.source.type !== "Literal" || typeof node.source.value !== "string")
        throw new Error(`${file}: dynamic import must use a literal path`);
      imports.push(node.source.value);
    },
    TSImportType(node) {
      imports.push(node.source.value);
    },
    CallExpression(node) {
      if (node.callee.type !== "Identifier" || node.callee.name !== "require") return;
      const source = node.arguments[0];
      if (source?.type !== "Literal" || typeof source.value !== "string")
        throw new Error(`${file}: require must use a literal path`);
      imports.push(source.value);
    },
  }).visit(parsed.program);
  return imports;
}

/** Paths are relative to src/client. Include the whole module graph, including public barrels. */
export function frontendViolations(files: ReadonlyMap<string, string>): string[] {
  const failures: string[] = [];
  const graph = new Map<string, string[]>();
  const units = new Set<string>();
  for (const [file, code] of files) {
    const [layer, slice, segment] = file.split("/");
    const rank = layers.indexOf(layer!);
    if (
      rank < 0 ||
      !slice ||
      (!["app", "shared"].includes(layer!) && segment !== "index.ts" && !segments.has(segment!))
    ) {
      failures.push(`${file}: invalid layer/slice/segment structure`);
      continue;
    }
    const ownUnit = unit(file);
    units.add(ownUnit);
    const edges: string[] = [];
    for (const spec of frontendImports(file, code)) {
      if (spec.startsWith("node:") || spec.startsWith("@/") || spec.startsWith("~/")) {
        failures.push(`${file}: unsupported frontend import ${spec}`);
        continue;
      }
      if (!spec.startsWith(".")) continue;
      const absolute = posix.resolve("/client", posix.dirname(file), spec);
      if (!absolute.startsWith("/client/")) {
        if (!commonContracts.has(absolute)) failures.push(`${file}: server implementation import ${spec}`);
        continue;
      }
      const target = absolute.slice("/client/".length);
      if (!files.has(target)) {
        failures.push(`${file}: unresolved import ${spec}`);
        continue;
      }
      edges.push(target);
      const targetRank = layers.indexOf(target.split("/")[0]!);
      const targetUnit = unit(target);
      if (targetRank < rank) failures.push(`${file}: upward dependency -> ${target}`);
      if (targetRank === rank && ownUnit !== targetUnit && layer !== "app" && layer !== "shared")
        failures.push(`${file}: sibling slice dependency -> ${target}`);
      if (ownUnit !== targetUnit && ![`${targetUnit}/index.ts`, `${targetUnit}/index.css`].includes(target))
        failures.push(`${file}: private module import -> ${target}`);
      if (ownUnit === targetUnit && target === `${ownUnit}/index.ts`)
        failures.push(`${file}: self barrel import -> ${target}`);
    }
    graph.set(file, edges);
  }
  for (const name of units) {
    if (name === "app/entrypoint" || name === "app/tests") continue;
    if (!files.has(`${name}/index.ts`) && !files.has(`${name}/index.css`)) failures.push(`${name}: missing public API`);
  }
  const visited = new Set<string>(),
    active = new Set<string>();
  function visit(file: string, path: string[]): void {
    if (active.has(file)) {
      failures.push(`circular dependency: ${[...path.slice(path.indexOf(file)), file].join(" -> ")}`);
      return;
    }
    if (visited.has(file)) return;
    visited.add(file);
    active.add(file);
    for (const target of graph.get(file) ?? []) visit(target, [...path, file]);
    active.delete(file);
  }
  for (const file of graph.keys()) visit(file, []);
  return failures;
}
