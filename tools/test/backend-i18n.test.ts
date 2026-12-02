import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { problemMessagesEn } from "../../apps/kumibase/src/api/problem-messages-en.ts";
import { isProblemCode, problemMessages, type ProblemCode } from "../../apps/kumibase/src/api/problem-messages.ts";
import { describeProblem } from "../../apps/kumibase/src/server/problem.ts";
import type { LedgerError } from "../../packages/attendance-leave/src/ledger.ts";
import { publicProblemCodes } from "./source-checks.ts";

const root = join(import.meta.dirname, "../..");
// This typed contract covers the ledger errors forwarded into ConflictError below.
const ledgerCodes: Record<LedgerError["code"], ProblemCode> = {
  insufficient_balance: "insufficient_balance",
  hourly_cap_exceeded: "hourly_cap_exceeded",
  hourly_not_allowed: "hourly_not_allowed",
  hourly_year_missing: "hourly_year_missing",
  hourly_unit_unconfirmed: "hourly_unit_unconfirmed",
  invalid_hours: "invalid_hours",
};
const forwarded: Record<string, ReadonlySet<string>> = {
  "packages/attendance-application/src/operations.ts": new Set(["ledger.errors[0]!.code"]),
  "apps/kumibase/src/server/http.ts": new Set(["err.code"]),
};
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "testing" || entry.name === "node_modules" || entry.name.startsWith(".")) return [];
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : path.endsWith(".ts") && !path.endsWith(".test.ts") ? [path] : [];
  });
const packages = readdirSync(join(root, "packages")).filter((name) => {
  const metadata = JSON.parse(readFileSync(join(root, "packages", name, "package.json"), "utf8")) as {
    kumibase?: { layer?: string };
  };
  return metadata.kumibase?.layer !== "poc";
});

describe("backend translation coverage", () => {
  it("requires Japanese and English text for every emitted public business error", () => {
    const failures: string[] = [];
    const scanned = [
      ...packages.flatMap((name) => files(join(root, "packages", name, "src"))),
      ...files(join(root, "apps/kumibase/src/server")),
      join(root, "apps/kumibase/src/entry-worker.ts"),
    ];
    let emitted = 0;
    for (const file of scanned) {
      const path = relative(root, file);
      const result = publicProblemCodes(path, readFileSync(file, "utf8"), forwarded[path]);
      failures.push(...result.unresolved);
      for (const code of result.codes) {
        emitted++;
        // Length validation shares a deliberately generic translated message.
        if (!isProblemCode(code) && !/^[a-z_]+_too_long$/.test(code))
          failures.push(`${relative(root, file)}: missing public translation ${code}`);
      }
      // These existing value-object helpers generate field-specific codes. New forms need review.
      for (const family of result.families)
        if (!["invalid_*", "*_required", "*_too_long"].includes(family))
          failures.push(`${relative(root, file)}: unreviewed dynamic error family ${family}`);
    }
    expect(emitted).toBeGreaterThan(300);
    expect(failures).toEqual([]);
    for (const code of Object.keys(ledgerCodes)) expect(isProblemCode(code), code).toBe(true);
  });
  it("rejects empty, untranslated or mismatched catalogue entries", () => {
    expect(Object.keys(problemMessagesEn).toSorted()).toEqual(Object.keys(problemMessages).toSorted());
    for (const [code, text] of Object.entries(problemMessages)) {
      expect(text.trim(), code).not.toBe("");
      expect(describeProblem("https://kumibase.test", code, "ja").detail).toBe(text);
    }
    for (const [code, text] of Object.entries(problemMessagesEn)) {
      expect(text.trim(), code).not.toBe("");
      expect(text, code).not.toMatch(/[ぁ-んァ-ヶ一-龠]|\{\{[^}]+\}\}/u);
      expect(describeProblem("https://kumibase.test", code, "en").detail).toBe(text);
    }
  });
});
