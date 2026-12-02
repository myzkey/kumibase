// Review-only independent probes. Not a replacement for the product test suite.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { calculate, type CalculationInput, type Punch } from "../../../../packages/attendance-engine/src/index.ts";
import { subtractIntervals, totalLength, type Interval } from "../../../../packages/datetime/src/index.ts";
import { createJpRules } from "../../../../packages/jp/src/index.ts";

let seed = 20261201;
const next = (limit: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed % limit;
};
const contains = (spans: Interval[], second: number) => spans.some((x) => x.start <= second && second < x.end);
// Integer second membership is an oracle independent of interval subtraction.
for (let n = 0; n < 1000; n++) {
  const a = [{ start: next(8), end: 8 + next(24) }];
  const cuts = Array.from({ length: next(6) }, () => ({ start: next(40) - 5, end: next(40) - 5 }));
  const validCuts = cuts.filter((x) => x.end > x.start);
  const actual = subtractIntervals(a, cuts);
  const expected = Array.from({ length: 50 }, (_, i) => i - 10).filter(
    (s) => contains(a, s) && !contains(validCuts, s),
  ).length;
  assert.equal(totalLength(actual), expected);
  assert.ok(actual.every((x) => x.end > x.start));
  assert.ok(actual.every((x, i) => i === 0 || actual[i - 1].end <= x.start));
  assert.equal(totalLength(subtractIntervals(actual, cuts)), expected);
}

const rules = createJpRules({ sme: true, specialMeasureWorkplace: false }).workingTime;
const dayStart = (date: string) => Date.parse(`${date}T00:00:00+09:00`) / 1000;
let checkedWeeks = 0;
for (let n = 0; n < 300; n++) {
  // A full Mon-Sun week, non-overlapping single shift/day, no fabricated breaks.
  const lengths = Array.from({ length: 7 }, () => next(12 * 3600 + 1));
  const punches: Punch[] = lengths.flatMap((duration, i) =>
    duration === 0
      ? []
      : [
          { kind: "clock_in" as const, at: dayStart(`2026-04-${String(6 + i).padStart(2, "0")}`) + 8 * 3600 },
          {
            kind: "clock_out" as const,
            at: dayStart(`2026-04-${String(6 + i).padStart(2, "0")}`) + 8 * 3600 + duration,
          },
        ],
  );
  const input: CalculationInput = {
    period: { start: "2026-04-06", end: "2026-04-12" },
    rules,
    timeZoneOffset: 9 * 3600,
    weekStart: 1,
    workSystem: { kind: "fixed" },
    punches,
    dayContext: (date) => ({
      legalHoliday: date === "2026-04-12",
      scheduledHoliday: date >= "2026-04-11",
      ...(date < "2026-04-11" ? { schedule: { start: 8 * 3600, end: 16 * 3600, breakSeconds: 0 } } : {}),
    }),
    options: { autoDeductBreakShortfall: false },
  };
  const before = JSON.stringify(punches);
  const result = calculate(input);
  const nonHoliday = lengths.slice(0, 6);
  // Independent weekly arithmetic: daily excess + excess of daily capped hours.
  const overtime =
    nonHoliday.reduce((s, x) => s + Math.max(0, x - 8 * 3600), 0) +
    Math.max(0, nonHoliday.reduce((s, x) => s + Math.min(x, 8 * 3600), 0) - 40 * 3600);
  const t = result.totals;
  assert.equal(
    t.workedSeconds,
    lengths.reduce((s, x) => s + x, 0),
  );
  assert.equal(t.overtimeSeconds, overtime);
  assert.equal(t.legalHolidaySeconds, lengths[6]);
  assert.equal(t.statutorySeconds + t.overtimeSeconds + t.legalHolidaySeconds, t.workedSeconds);
  assert.equal(t.withinScheduledSeconds + t.extraWithinStatutorySeconds, t.statutorySeconds);
  assert.ok(Object.values(t).every((v) => Number.isInteger(v) && v >= 0));
  assert.deepEqual(calculate(input), result);
  assert.deepEqual(calculate({ ...input, punches: punches.toReversed() }), result);
  assert.equal(JSON.stringify(punches), before);
  // Work quantity survives a split only with complete original punches and matching contexts.
  const left = calculate({ ...input, period: { start: "2026-04-06", end: "2026-04-08" } });
  const right = calculate({ ...input, period: { start: "2026-04-09", end: "2026-04-12" } });
  for (const key of [
    "workedSeconds",
    "overtimeSeconds",
    "legalHolidaySeconds",
    "statutorySeconds",
    "lateNightSeconds",
  ] as const)
    assert.equal(left.totals[key] + right.totals[key], t[key]);
  checkedWeeks++;
}
const report = {
  seed: 20261201,
  intervalCases: 1000,
  fixedWeekCases: checkedWeeks,
  passed: true,
  scope:
    "Integer intervals; fixed 8h/40h, one shift per day, Sunday holiday, no automatic deduction; no flex/variable/leave/legal certification",
};
writeFileSync(
  fileURLToPath(new URL("./invariant-probes.json", import.meta.url)),
  JSON.stringify(report, null, 2) + "\n",
);
process.stdout.write(JSON.stringify(report) + "\n");
