import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import fc from "fast-check";

import { calculate, type Punch } from "../../packages/attendance-engine/src/index.ts";
import { addDays, atLocalTime, parseLocalDate, weekday } from "../../packages/datetime/src/index.ts";
import { amendmentsInForce, createJpRules, lawRulesOn } from "../../packages/jp/src/index.ts";

const directory = fileURLToPath(new URL("../", import.meta.url));
const threshold = 216000;
const safeMax = Number.MAX_SAFE_INTEGER;
const started = performance.now();
const seed = Number(process.env.FORMAL_SEED ?? 20261212);
const numRuns = Number(process.env.FORMAL_RUNS ?? 150);
assert(Number.isInteger(seed) && seed >= -2147483648 && seed <= 2147483647, "FORMAL_SEED must be int32");
assert(Number.isInteger(numRuns) && numRuns >= 1 && numRuns <= 10000, "FORMAL_RUNS must be 1..10000");
if (process.env.CI)
  assert(numRuns >= 150 && !process.env.FORMAL_PATH && !process.env.FORMAL_PROPERTY, "CI must run all properties");

function command(executable: string, args: string[]) {
  const result = spawnSync(executable, args, {
    cwd: directory,
    encoding: "utf8",
    timeout: 180000,
    maxBuffer: 8_000_000,
  });
  if (result.error || result.status !== 0)
    throw new Error(
      `${executable} ${args.join(" ")} failed\n${result.error ?? ""}\n${result.stdout}\n${result.stderr}`,
    );
  return result.stdout;
}

// Reject local proof escape hatches before compiling. Kernel dependency audit follows the build.
for (const file of [
  "KumiBase.lean",
  "Main.lean",
  "Audit.lean",
  ...readdirSync(`${directory}/KumiBase`).map((name) => `KumiBase/${name}`),
]) {
  assert(file.endsWith(".lean"), `unexpected proof source: ${file}`);
  const source = readFileSync(`${directory}/${file}`, "utf8");
  assert(
    !/\b(sorry|admit|axiom|unsafe|partial|native_decide|implemented_by|extern)\b/.test(source),
    `proof escape hatch: ${file}`,
  );
}
command("lake", ["build"]);
process.stdout.write(command("lake", ["env", "lean", "Audit.lean"]));

const binary = `${directory}/.lake/build/bin/kumibase-check`;
type Request = { id: string; kind: string; [key: string]: unknown };
type Response = { id?: string; ok: boolean; expected?: unknown; error?: string; specId?: string };
let checked = 0;
function judge(cases: Request[], accepted = true) {
  assert(cases.length > 0, "no cases may be silently skipped");
  const result = spawnSync(binary, [], {
    input: cases.map((entry) => JSON.stringify(entry)).join("\n") + "\n",
    encoding: "utf8",
    timeout: 10000,
    maxBuffer: 8_000_000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, accepted ? 0 : 1, `${result.stderr}\n${result.stdout}`);
  const responses: Response[] = result.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(responses.length, cases.length, "transport dropped a case");
  for (const [index, response] of responses.entries()) {
    assert.equal(
      response.ok,
      accepted,
      JSON.stringify({ law: "労働基準法37条・36条・39条・109条等（対応表参照）", input: cases[index], response }),
    );
    if (accepted) assert.equal(response.id, cases[index]!.id, "response correlation mismatch");
  }
  checked += responses.length;
  return responses;
}

const dateKey = (date: string) => {
  parseLocalDate(date);
  return Number(date.replaceAll("-", ""));
};
function lawCase(date: string, sme: boolean, specialMeasureWorkplace = false): Request {
  const profile = { sme, specialMeasureWorkplace };
  return {
    id: `law-${date}-${sme}-${specialMeasureWorkplace}`,
    kind: "law",
    date: dateKey(date),
    sme,
    ids: amendmentsInForce(date, profile).map((entry) => entry.id),
    enabled: lawRulesOn(date, profile).overtimeOver60h.enabled,
  };
}

const boundaries: Request[] = [];
for (const date of [
  "2001-04-01",
  "2010-03-31",
  "2010-04-01",
  "2019-03-31",
  "2019-04-01",
  "2020-03-31",
  "2020-04-01",
  "2023-03-31",
  "2023-04-01",
  "9999-12-31",
]) {
  for (const sme of [false, true]) for (const special of [false, true]) boundaries.push(lawCase(date, sme, special));
}
for (const before of [0, threshold - 1, threshold, threshold + 1, safeMax - 1]) {
  for (const today of [0, 1])
    boundaries.push({
      id: `increment-${before}-${today}`,
      kind: "increment",
      threshold,
      before,
      today,
      result: Math.max(0, before + today - threshold) - Math.max(0, before - threshold),
    });
}
for (const total of [0, threshold - 1, threshold, threshold + 1, safeMax]) {
  boundaries.push({
    id: `total-${total}`,
    kind: "total",
    threshold,
    days: [total],
    result: Math.max(0, total - threshold),
  });
}
boundaries.push({ id: "empty", kind: "total", threshold, days: [], result: 0 });
judge(boundaries);

function property<T>(name: string, arbitrary: fc.Arbitrary<T>, check: (value: T) => void) {
  if (process.env.FORMAL_PROPERTY && process.env.FORMAL_PROPERTY !== name) return;
  process.stdout.write(`PBT ${name}: seed=${seed}, runs=${numRuns}\n`);
  fc.assert(
    fc.property(arbitrary, (value) => {
      check(value);
    }),
    { seed, numRuns, ...(process.env.FORMAL_PATH ? { path: process.env.FORMAL_PATH } : {}), verbose: true },
  );
}
assert(
  !process.env.FORMAL_PROPERTY || ["law", "increment", "engine"].includes(process.env.FORMAL_PROPERTY),
  "unknown property",
);

property(
  "law",
  fc.record({
    year: fc.integer({ min: 2002, max: 2100 }),
    day: fc.integer({ min: 1, max: 365 }),
    sme: fc.boolean(),
    special: fc.boolean(),
  }),
  ({ year, day, sme, special }) => judge([lawCase(addDays(`${year}-01-01`, day - 1), sme, special)]),
);
property(
  "increment",
  fc.record({
    before: fc.integer({ min: 0, max: 2_000_000 }),
    today: fc.integer({ min: 0, max: 86400 }),
    limit: fc.integer({ min: 0, max: 300000 }),
  }),
  ({ before, today, limit }) =>
    judge([
      {
        id: "arithmetic",
        kind: "increment",
        threshold: limit,
        before,
        today,
        result: Math.max(0, before + today - limit) - Math.max(0, before - limit),
      },
    ]),
);

function engineCase(start: string, durations: number[], sme: boolean, special: boolean, holiday: number) {
  const rules = createJpRules({ sme, specialMeasureWorkplace: special }).workingTime;
  const punches: Punch[] = durations.flatMap((seconds, index) => {
    if (seconds === 0) return [];
    const at = atLocalTime(addDays(start, index), 0, 32400);
    return [
      { kind: "clock_in", at },
      { kind: "clock_out", at: at + seconds },
    ];
  });
  const eligible: number[] = [];
  const cases: Request[] = [];
  let before = 0;
  let previousPremium = 0;
  for (let index = 0; index < durations.length; index++) {
    const end = addDays(start, index);
    const report = calculate({
      period: { start, end },
      rules,
      timeZoneOffset: 32400,
      weekStart: 1,
      workSystem: { kind: "fixed" },
      punches,
      dayContext: (date) => ({ legalHoliday: weekday(date) === holiday, scheduledHoliday: false }),
    });
    const lastDay = report.days.at(-1)!;
    // Independent milestone; never use the TS provider's enabled flag as the oracle.
    const enabled = dateKey(end) >= (sme ? 20230401 : 20100401);
    const today = enabled ? lastDay.overtimeSeconds : 0;
    eligible.push(today);
    cases.push({
      id: `prefix-${index}`,
      kind: "total",
      threshold,
      days: [...eligible],
      result: report.totals.overtimeOver60hSeconds,
    });
    cases.push({
      id: `increment-${index}`,
      kind: "increment",
      threshold,
      before,
      today,
      result: report.totals.overtimeOver60hSeconds - previousPremium,
    });
    if (sme && start < "2023-04-01" && end >= "2023-04-01") {
      assert(
        report.warnings.some((warning) => warning.code === "overtime_premium_transition_requires_review"),
        "2023 transition must remain under review",
      );
    }
    previousPremium = report.totals.overtimeOver60hSeconds;
    before += today;
  }
  judge(cases);
  return cases;
}
// Positive threshold-crossing witness avoids zero-only generated coverage.
engineCase(
  "2026-04-01",
  Array.from({ length: 31 }, () => 14 * 3600),
  false,
  false,
  0,
);
for (const [start, sme] of [
  ["2010-03-16", false],
  ["2023-03-16", true],
] as const)
  engineCase(
    start,
    Array.from({ length: 31 }, () => 14 * 3600),
    sme,
    false,
    0,
  );
property(
  "engine",
  fc.record({
    start: fc.constantFrom("2009-06-01", "2010-03-16", "2023-03-16", "2026-04-01", "2028-02-16", "2026-12-16"),
    durations: fc.array(fc.integer({ min: 0, max: 86399 }), { minLength: 1, maxLength: 31 }),
    sme: fc.boolean(),
    special: fc.boolean(),
    holiday: fc.integer({ min: 0, max: 6 }),
  }),
  ({ start, durations, sme, special, holiday }) => engineCase(start, durations, sme, special, holiday),
);

// Mutated implementations are isolated test doubles; production sources are never patched.
const resetEveryDay = (days: number[]) => days.reduce((sum, day) => sum + Math.max(0, day - threshold), 0);
const inclusiveExcess = (total: number) => Math.max(0, total - threshold + 1);
const cumulativeInsteadOfIncrement = (before: number, today: number) => Math.max(0, before + today - threshold);
const mutants: Request[] = [
  { id: "negative-without-clamp", kind: "total", threshold, days: [1], result: 1 - threshold },
  { id: "inclusive-threshold", kind: "total", threshold, days: [threshold], result: inclusiveExcess(threshold) },
  { id: "daily-reset", kind: "total", threshold, days: [threshold, 1], result: resetEveryDay([threshold, 1]) },
  {
    id: "double-count-cumulative",
    kind: "increment",
    threshold,
    before: threshold + 1,
    today: 1,
    result: cumulativeInsteadOfIncrement(threshold + 1, 1),
  },
  { ...lawCase("2023-03-31", true), id: "early-2023", enabled: true },
  { ...lawCase("2010-04-01", true), id: "wrong-profile", ids: ["2010-overtime-premium-large", "2010-hourly-leave"] },
  {
    ...lawCase("2019-04-01", false),
    id: "drop-same-day",
    ids: ["2010-overtime-premium-large", "2010-hourly-leave", "2019-workstyle-large"],
  },
];
judge(mutants, false);
// Exercise fast-check's failure and shrinking path against an intentionally broken daily-reset implementation.
const mutationProbe = fc.check(
  fc.property(fc.integer({ min: 1, max: 1000 }), (tail) => {
    judge([
      {
        id: "pbt-daily-reset",
        kind: "total",
        threshold,
        days: [threshold, tail],
        result: resetEveryDay([threshold, tail]),
      },
    ]);
  }),
  { seed, numRuns: 50 },
);
assert(mutationProbe.failed, "PBT must detect the reset mutant");
assert.deepEqual(mutationProbe.counterexample, [1], "counterexample must shrink to a one-second excess");
process.stdout.write(
  `PBT mutant rejected and minimized: seed=${seed}, path=${mutationProbe.counterexamplePath}, days=[216000,1]\n`,
);

// A known, valid engine result is deliberately corrupted and must be rejected.
const witness = engineCase(
  "2026-04-01",
  Array.from({ length: 31 }, () => 14 * 3600),
  false,
  false,
  0,
).at(-2)!;
assert(Number(witness.result) > 0, "non-vacuous positive premium witness");
judge([{ ...witness, id: "engine-output-plus-one", result: Number(witness.result) + 1 }], false);
for (const value of [-1, 0.5, safeMax + 1])
  judge([{ id: "invalid-number", kind: "total", threshold, days: [value], result: 0 }], false);
judge([{ id: "unsafe-sum", kind: "total", threshold, days: [safeMax, 1], result: 0 }], false);
judge([{ id: "unknown", kind: "unknown" }], false);
for (const date of [20010331, 20230229, 20231301, 20230400, 100000101]) {
  judge([{ ...lawCase("2023-04-01", true), id: "invalid-date", date }], false);
}
judge([lawCase("2024-02-29", true)]);
judge([{ id: "unsafe-increment", kind: "increment", threshold, before: safeMax, today: 1, result: 0 }], false);
for (const input of ["", "\n"]) {
  const emptyInput = spawnSync(binary, [], { input, encoding: "utf8", timeout: 10000 });
  assert.equal(emptyInput.status, 1, "empty input must not silently pass");
}
const malformed = spawnSync(binary, [], { input: "{\n", encoding: "utf8", timeout: 10000 });
assert.equal(malformed.status, 1);
const malformedResponse: Response = JSON.parse(malformed.stdout);
assert.equal(malformedResponse.ok, false);
process.stdout.write(
  `PASS: ${checked} checker cases; 8/8 mutants rejected; seed=${seed}; ${(performance.now() - started).toFixed(0)}ms (build included)\n`,
);
