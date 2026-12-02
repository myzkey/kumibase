export type JsonDifference = {
  path: string;
  reason: "missing" | "extra" | "type" | "value" | "length" | "empty" | "placeholders";
};
type Options = { values?: boolean; translations?: boolean };
const kind = (value: unknown) => (value === null ? "null" : Array.isArray(value) ? "array" : typeof value);
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const child = (path: string, key: string) => `${path}/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;
const placeholders = (text: string) =>
  [...new Set([...text.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/gu)].map((match) => match[1]!))].toSorted();

/** Compare parsed JSON without relying on object key order or printing translated/user values. */
export function compareJson(left: unknown, right: unknown, options: Options = {}): JsonDifference[] {
  const differences: JsonDifference[] = [];
  function visit(a: unknown, b: unknown, path: string): void {
    if (kind(a) !== kind(b)) {
      differences.push({ path, reason: "type" });
      return;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) differences.push({ path, reason: "length" });
      for (let index = 0; index < Math.min(a.length, b.length); index++)
        visit(a[index], b[index], child(path, String(index)));
    } else if (object(a) && object(b)) {
      for (const key of Object.keys(a).toSorted()) {
        if (!Object.hasOwn(b, key)) differences.push({ path: child(path, key), reason: "missing" });
        else visit(a[key], b[key], child(path, key));
      }
      for (const key of Object.keys(b).toSorted())
        if (!Object.hasOwn(a, key)) differences.push({ path: child(path, key), reason: "extra" });
    } else {
      if (options.values && a !== b) differences.push({ path, reason: "value" });
      if (options.translations) {
        if (typeof a !== "string" || typeof b !== "string") differences.push({ path, reason: "type" });
        else {
          if (!a.trim() || !b.trim()) differences.push({ path, reason: "empty" });
          if (JSON.stringify(placeholders(a)) !== JSON.stringify(placeholders(b)))
            differences.push({ path, reason: "placeholders" });
        }
      }
    }
  }
  visit(left, right, "$");
  return differences;
}
