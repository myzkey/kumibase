import { addDays, anniversaryAfterMonths, anniversaryAfterYears } from "@kumibase/datetime";

import type { WorkProtectionConditions, WorkRestriction } from "./work-protection.ts";
import { maternityPeriod } from "./work-protection.ts";
export type ProtectedDayFacts = {
  date: string;
  workedSeconds: number;
  prescribedExcessSeconds: number;
  statutoryOvertimeSeconds: number;
  holidaySeconds: number;
  nightSeconds: number;
};
export type ProtectedMonthFacts = {
  start: string;
  end: string;
  statutoryOvertimeSeconds: number;
  prescribedExcessSeconds: number;
  flex: boolean;
  flexPeriodStart?: string;
  flexPeriodEnd?: string;
  days: readonly ProtectedDayFacts[];
};
export type WorkProtectionFinding = {
  code:
    | "protected_work_prohibited"
    | "protected_prescribed_overtime"
    | "protected_statutory_overtime"
    | "protected_holiday_work"
    | "protected_night_work"
    | "protected_monthly_overtime"
    | "protected_annual_overtime"
    | "work_protection_requires_review"
    | "birth_date_confirmation_required";
  date: string;
  seconds: number;
  limitSeconds: number;
};
/** Actual work remains recorded. Partial flex windows without a statutory allocation never become a zero/success. */
export function assessWorkProtection(
  conditions: WorkProtectionConditions,
  current: ProtectedMonthFacts,
  history: readonly ProtectedMonthFacts[],
  today: string,
): WorkProtectionFinding[] {
  const findings: WorkProtectionFinding[] = [];
  const add = (code: WorkProtectionFinding["code"], date: string, seconds = 0, limitSeconds = 0) => {
    if (!findings.some((f) => f.code === code && f.date === date)) findings.push({ code, date, seconds, limitSeconds });
  };
  const periods = [...history.filter((m) => m.start !== current.start), current];
  const inRange = (day: ProtectedDayFacts, r: { start: string; end: string }) =>
    r.start <= day.date && day.date <= r.end;
  for (const restriction of conditions.restrictions) {
    if (restriction.end < current.start || restriction.start > current.end) continue;
    const days = current.days.filter((d) => inRange(d, restriction));
    for (const d of days) {
      if (restriction.kind === "no_work" && d.workedSeconds > 0)
        add("protected_work_prohibited", d.date, d.workedSeconds);
      if (restriction.kind === "no_night_work" && d.nightSeconds > 0)
        add("protected_night_work", d.date, d.nightSeconds);
      if (restriction.kind === "no_holiday_work" && d.holidaySeconds > 0)
        add("protected_holiday_work", d.date, d.holidaySeconds);
      if (!current.flex && restriction.kind === "no_prescribed_overtime" && d.prescribedExcessSeconds > 0)
        add("protected_prescribed_overtime", d.date, d.prescribedExcessSeconds);
      if (!current.flex && restriction.kind === "no_statutory_overtime" && d.statutoryOvertimeSeconds > 0)
        add("protected_statutory_overtime", d.date, d.statutoryOvertimeSeconds);
    }
    const currentCovered =
      restriction.start <= (current.flexPeriodStart ?? current.start) &&
      restriction.end >= (current.flexPeriodEnd ?? current.end);
    if (current.flex && ["no_statutory_overtime", "no_prescribed_overtime"].includes(restriction.kind)) {
      if (restriction.kind === "no_prescribed_overtime" && days.some((day) => day.holidaySeconds > 0))
        add("work_protection_requires_review", current.end);
      const excess =
        restriction.kind === "no_statutory_overtime"
          ? current.statutoryOvertimeSeconds
          : current.prescribedExcessSeconds;
      if (excess > 0 && days.some((d) => d.workedSeconds > 0))
        add(
          currentCovered
            ? restriction.kind === "no_statutory_overtime"
              ? "protected_statutory_overtime"
              : "protected_prescribed_overtime"
            : "work_protection_requires_review",
          current.end,
          excess,
        );
    }
    if (restriction.kind === "overtime_24_150") assessCap(restriction);
  }
  function assessCap(r: WorkRestriction) {
    const annualStart = r.annualStart!;
    const annualEnd = addDays(anniversaryAfterYears(annualStart, 1), -1);
    let annual = 0,
      annualComplete = true;
    const byDate = new Map(periods.flatMap((m) => m.days).map((d) => [d.date, d]));
    const coveredDays = new Set<string>();
    for (let monthIndex = 0; monthIndex < 12; monthIndex++) {
      const start = anniversaryAfterMonths(annualStart, monthIndex),
        end = addDays(anniversaryAfterMonths(annualStart, monthIndex + 1), -1);
      if (start > current.end) break;
      let total = 0,
        complete = true;
      const matching = periods.filter((m) => m.start <= end && m.end >= start);
      for (const period of matching) {
        const entire = period.start >= start && period.end <= end;
        if (period.flex) {
          if (!entire) {
            complete = false;
            continue;
          }
          total += period.statutoryOvertimeSeconds;
        } else
          total += period.days
            .filter((d) => d.date >= start && d.date <= end)
            .reduce((s, d) => s + d.statutoryOvertimeSeconds, 0);
      }
      // Every elapsed calendar day in the request year must be covered, including genuine zero days.
      const finish = end < current.end ? end : current.end;
      for (let day = start; day <= finish; day = addDays(day, 1)) {
        if (!byDate.has(day)) complete = false;
        else coveredDays.add(day);
      }
      if (start <= current.end && end >= current.start) {
        if (!complete) add("work_protection_requires_review", finish);
        if (total > 24 * 3600) add("protected_monthly_overtime", finish, total, 24 * 3600);
      }
      annual += total;
      annualComplete &&= complete;
    }
    if (!annualComplete) add("work_protection_requires_review", current.end);
    if (annual > 150 * 3600) add("protected_annual_overtime", current.end, annual, 150 * 3600);
    // annualEnd bounds the comparison even when reports extend beyond a request year.
    if (current.start > annualEnd || coveredDays.size === 0) add("work_protection_requires_review", current.end);
  }
  const maternity = conditions.maternity;
  if (maternity) {
    const plan = maternityPeriod(maternity);
    if (!maternity.birthDate && today > maternity.dueDate && current.end >= maternity.dueDate)
      add("birth_date_confirmation_required", current.end < today ? current.end : today);
    for (const d of current.days) {
      if (plan.start && plan.start <= d.date && d.date <= plan.end && d.workedSeconds > 0)
        add("protected_work_prohibited", d.date, d.workedSeconds);
      if (!maternity.birthDate && d.date > maternity.dueDate && d.date <= today && d.workedSeconds > 0)
        add("birth_date_confirmation_required", d.date);
    }
  }
  return findings;
}
