import { readFileSync } from "node:fs";
import { join } from "node:path";

/** アプリより新しいDBを古いコードで開かない。 */
export function latestMigrationTimestamp(folder: string): number {
  const value: unknown = JSON.parse(readFileSync(join(folder, "meta", "_journal.json"), "utf8"));
  if (!value || typeof value !== "object" || !("entries" in value) || !Array.isArray(value.entries))
    throw new Error("invalid migration journal");
  const timestamps = value.entries.map((e: unknown) => {
    if (!e || typeof e !== "object" || !("when" in e) || typeof e.when !== "number")
      throw new Error("invalid migration journal");
    return e.when;
  });
  return Math.max(0, ...timestamps);
}
