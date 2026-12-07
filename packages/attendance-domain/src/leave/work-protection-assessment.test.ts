import { eachDate, anniversaryAfterMonths, addDays } from "@kumibase/datetime";
import { describe, expect, it } from "vitest";

import { assessWorkProtection, type ProtectedMonthFacts } from "./work-protection-assessment.ts";
import type { WorkProtectionConditions, WorkRestriction } from "./work-protection.ts";
const H = 3600;
function month(start = "2026-04-01", overtime = 0): ProtectedMonthFacts {
  const end = addDays(anniversaryAfterMonths(start, 1), -1);
  let remaining = overtime;
  const days = eachDate(start, end).map((date) => {
    const seconds = Math.min(remaining, H);
    remaining -= seconds;
    return {
      date,
      workedSeconds: seconds ? 8 * H + seconds : 0,
      statutoryOvertimeSeconds: seconds,
      prescribedExcessSeconds: seconds,
      holidaySeconds: 0,
      nightSeconds: 0,
    };
  });
  return { start, end, statutoryOvertimeSeconds: overtime, prescribedExcessSeconds: overtime, flex: false, days };
}
const restriction = (kind: WorkRestriction["kind"]): WorkRestriction => ({
  kind,
  basis: "company",
  start: "2026-04-01",
  end: "2027-03-31",
  requestedOn: "2026-03-01",
  reference: "資料",
  childBirthDate: null,
  annualStart: kind === "overtime_24_150" ? "2026-04-01" : null,
});
const conditions = (kind: WorkRestriction["kind"]): WorkProtectionConditions => ({
  reference: "参照",
  restrictions: [restriction(kind)],
  maternity: null,
});
describe("individual work restriction assessment", () => {
  it.each(["no_work", "no_prescribed_overtime", "no_statutory_overtime", "no_holiday_work", "no_night_work"] as const)(
    "detects actual %s violations while preserving the input",
    (kind) => {
      const input = month();
      input.days[0]!.workedSeconds = 9 * H;
      input.days[0]!.prescribedExcessSeconds = H;
      input.days[0]!.statutoryOvertimeSeconds = H;
      input.days[0]!.holidaySeconds = H;
      input.days[0]!.nightSeconds = H;
      const original = structuredClone(input);
      expect(assessWorkProtection(conditions(kind), input, [], "2026-05-01").length).toBeGreaterThan(0);
      expect(input).toEqual(original);
    },
  );
  it.each([24 * H, 24 * H + 1])(
    "uses a strict greater-than comparison at the 24-hour monthly boundary %i",
    (seconds) => {
      const current = month("2026-04-01", seconds),
        findings = assessWorkProtection(conditions("overtime_24_150"), current, [], "2026-05-01");
      expect(findings.some((f) => f.code === "protected_monthly_overtime")).toBe(seconds > 24 * H);
      expect(findings.some((f) => f.code === "work_protection_requires_review")).toBe(false);
    },
  );
  it("detects the 150-hour annual excess even when each month is below 24 hours", () => {
    const months = Array.from({ length: 7 }, (_, i) => month(anniversaryAfterMonths("2026-04-01", i), 22 * H));
    const findings = assessWorkProtection(conditions("overtime_24_150"), months[6]!, months.slice(0, 6), "2026-11-01");
    expect(findings).toContainEqual({
      code: "protected_annual_overtime",
      date: "2026-10-31",
      seconds: 154 * H,
      limitSeconds: 150 * H,
    });
    expect(findings.some((f) => f.code === "protected_monthly_overtime")).toBe(false);
  });
  it("requires settlement attribution when a restriction covers only the final month of a multi-month flex period", () => {
    const current = {
      ...month("2026-06-01", 2 * H),
      flex: true,
      flexPeriodStart: "2026-04-01",
      flexPeriodEnd: "2026-06-30",
    };
    const partial = conditions("no_statutory_overtime");
    partial.restrictions[0]!.start = "2026-06-01";
    partial.restrictions[0]!.end = "2026-06-30";
    expect(assessWorkProtection(partial, current, [], "2026-07-01")).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "work_protection_requires_review" })]),
    );
    const complete = conditions("no_statutory_overtime");
    expect(assessWorkProtection(complete, current, [], "2026-07-01")).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "protected_statutory_overtime", seconds: 2 * H })]),
    );
  });
  it("never treats missing historical records or an unallocated partial flex window as zero", () => {
    expect(assessWorkProtection(conditions("overtime_24_150"), month("2026-06-01"), [], "2026-07-01")).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "work_protection_requires_review" })]),
    );
    const current = { ...month("2026-04-01", H), flex: true },
      c = conditions("no_statutory_overtime");
    c.restrictions[0]!.start = "2026-04-02";
    current.days[1]!.workedSeconds = H;
    expect(assessWorkProtection(c, current, [], "2026-05-01")).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "work_protection_requires_review" })]),
    );
  });
});
