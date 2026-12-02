import { evaluateAgreement36 } from "../../../../packages/attendance-compliance/src/index.ts";
import { calculateFlexMonth } from "../../../../packages/attendance-engine/src/flex.ts";
import { calculate } from "../../../../packages/attendance-engine/src/index.ts";
/** Review-only probes; no production logic is changed. Run: node docs/reviews/attendance/evidence/calculation-probes.ts */
import { computeLedger, balanceOn } from "../../../../packages/attendance-leave/src/index.ts";
import { atLocalTime } from "../../../../packages/datetime/src/index.ts";
import { createJpRules } from "../../../../packages/jp/src/index.ts";
const rules = createJpRules({ sme: true, specialMeasureWorkplace: false });
const H = 3600;
const result = [];
const ledger = computeLedger({
  grants: [{ id: "g", date: "2026-04-01", days: 10, expiresOn: "2028-04-01" }],
  usages: [{ id: "future", date: "2026-12-10", unit: "day" }],
  hoursPerDay: 8,
  yearStarts: ["2026-04-01"],
  rules: rules.annualLeave,
});
result.push({
  id: "CAL-001",
  case: "historical balance with future usage",
  expected: { days: 10, hours: 0 },
  actual: balanceOn(ledger, "2026-04-01"),
  basis: "10 granted - 0 used as of 2026-04-01 = 10; future reservations must be separate",
});
const months = [
  { periodStart: "2026-03-01", periodEnd: "2026-03-31", overtimeSeconds: 90 * H, legalHolidaySeconds: 0 },
  { periodStart: "2026-04-01", periodEnd: "2026-04-30", overtimeSeconds: 90 * H, legalHolidaySeconds: 0 },
];
const agreement = {
  id: "a",
  periodStart: "2026-04-01",
  general: { monthly: 45 * H, annual: 360 * H },
  special: { monthlyWithHoliday: 99 * H, annual: 720 * H, maxMonthsOverGeneral: 6 },
};
const without = evaluateAgreement36({ agreement, months, rules: rules.overtimeLimits });
const withHistory = evaluateAgreement36({
  agreement,
  months,
  rules: rules.overtimeLimits,
  limitsApplyFrom: "2025-04-01",
});
result.push({
  id: "CAL-002",
  case: "agreement renewal average",
  expected: "law_multi_month_average_80h, (90+90)/2=90h",
  actualDefault: without.map((x) => x.code),
  actualWithHistory: withHistory.map((x) => x.code),
  basis: "Labour Standards Act 36(6)(3); prior agreement assumed subject to same caps",
});
const common = {
  frameBasis: "statutory" as const,
  scheduledWorkdays: 0,
  weeklyLimit: 40 * H,
  dailyLimit: 8 * H,
  multiMonthWeeklyAverageLimit: 50 * H,
  leaveSeconds: 0,
};
const a = calculateFlexMonth({
  ...common,
  settlement: { months: 2, index: 0, prior: [] },
  calendarDays: 31,
  actualSeconds: 630000,
  lastDate: "2026-05-31",
});
const b = calculateFlexMonth({
  ...common,
  settlement: { months: 2, index: 1, prior: [a.result.summary] },
  calendarDays: 30,
  actualSeconds: 624857,
  lastDate: "2026-06-30",
});
result.push({
  id: "CAL-003",
  case: "two-month frame rounding",
  expectedFrame: Math.floor((61 * 40 * H) / 7),
  actualFrame: a.result.legalFrameSeconds + b.result.legalFrameSeconds,
  actualTotalWork: 630000 + 624857,
  expectedOvertime: 0,
  actualOvertime: a.overtimeSeconds + b.overtimeSeconds,
  basis: "single 61-day settlement frame: floor(61*40*3600/7)=1254857 seconds",
});
const p = (kind: "clock_in" | "clock_out", h: number) => ({ kind, at: atLocalTime("2026-04-01", h * H, 9 * H) });
const auto = calculate({
  period: { start: "2026-04-01", end: "2026-04-30" },
  rules: rules.workingTime,
  timeZoneOffset: 9 * H,
  weekStart: 0,
  workSystem: { kind: "fixed" },
  punches: [p("clock_in", 9), p("clock_out", 17)],
  dayContext: () => ({
    legalHoliday: false,
    scheduledHoliday: false,
    schedule: { start: 9 * H, end: 18 * H, breakSeconds: H },
  }),
  options: { autoDeductBreakShortfall: true },
});
result.push({
  id: "CAL-004",
  case: "automatic deduction without evidence of actual break",
  expectedWorkedIfActuallyContinuouslyWorking: 8 * H,
  actualWorked: auto.totals.workedSeconds,
  actualDeducted: auto.days[0]?.deductedBreakSeconds,
  warnings: auto.warnings.map((x) => x.code),
  basis: "8h actual continuous work; legal break duty does not establish that 45min break occurred",
});
for (const hoursPerDay of [8, 4]) {
  const r = computeLedger({
    grants: [{ id: "g", date: "2026-04-01", days: 10, expiresOn: "2028-04-01" }],
    usages: [{ id: "historic-seven-hours", date: "2026-04-10", unit: "hours", hours: 7 }],
    hoursPerDay,
    yearStarts: ["2026-04-01"],
    rules: rules.annualLeave,
  });
  result.push({
    id: "CAL-006",
    case: "change contracted day length 8h to 4h",
    hoursPerDay,
    actualErrors: r.errors,
    actualBalance: balanceOn(r, "2026-07-01"),
    basis:
      "a previously valid 7h usage must remain a valid historical transaction; conversion of residual hours needs agreed date-effective rules",
  });
}
process.stdout.write(JSON.stringify({ reviewDate: "2026-12-01", results: result }, null, 2) + "\n");
