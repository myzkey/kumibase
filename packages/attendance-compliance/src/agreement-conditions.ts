import { anniversaryAfterMonths, isValidLocalDate } from "@kumibase/datetime";

import type { Finding } from "./agreement36.ts";

export type AgreementTimeWindow = { readonly start: number; readonly end: number };
export type AgreementConditions = {
  readonly generalDailyOvertimeSeconds: number;
  readonly specialDailyOvertimeSeconds: number | null;
  readonly employeeIds: readonly string[] | null;
  readonly holidayWork: null | {
    readonly maxDaysPerMonth: number;
    readonly maxSecondsPerDay: number;
    readonly windows: readonly AgreementTimeWindow[];
  };
};
export type AgreementDayFigures = {
  readonly date: string;
  readonly overtimeSeconds: number;
  readonly holidayIntervals: readonly AgreementTimeWindow[];
};
export type AgreementConditionFindingCode =
  | "agreement_employee_not_covered"
  | "daily_over_agreement"
  | "holiday_work_not_permitted"
  | "holiday_days_over_agreement"
  | "holiday_hours_over_agreement"
  | "holiday_time_outside_agreement";
export type AgreementConditionFinding = Omit<Finding, "code"> & { code: AgreementConditionFindingCode };
export type EvaluateAgreementConditionsParams = {
  conditions: AgreementConditions;
  employeeId: string;
  /** 36協定の1月の起算日。日付はローカル暦日、区間はその日の0時からの秒。 */
  periodStart: string;
  days: readonly AgreementDayFigures[];
  useSpecialDaily?: boolean;
  /** Flex has monthly/annual overtime, not daily statutory extension. Holiday conditions still apply. */
  dailyOvertimeApplicable?: boolean;
  periodOvertimeSeconds?: number;
};
const fail = (field: string): never => {
  throw new RangeError(`invalid agreement conditions: ${field}`);
};
function object(raw: unknown, keys: readonly string[], field: string): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail(field);
  const value = Object.fromEntries(Object.entries(raw));
  if (Object.keys(value).some((key) => !keys.includes(key))) return fail(field);
  return value;
}
function integer(raw: unknown, minimum: number, maximum: number, field: string): number {
  if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < minimum || raw > maximum) return fail(field);
  return raw;
}
function uuid(raw: unknown): string {
  if (typeof raw !== "string") return fail("employeeId");
  const value = raw.trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)) return fail("employeeId");
  return value;
}
function window(raw: unknown): AgreementTimeWindow {
  const value = object(raw, ["start", "end"], "window"),
    start = integer(value.start, 0, 86400, "window.start"),
    end = integer(value.end, 0, 86400, "window.end");
  if (start >= end) return fail("window must be a nonempty half-open interval");
  return { start, end };
}

/** Validate and detach all nested data; a caller cannot later change the agreed conditions. */
export function validateAgreementConditions(input: unknown): AgreementConditions {
  const raw = object(
    input,
    ["generalDailyOvertimeSeconds", "specialDailyOvertimeSeconds", "employeeIds", "holidayWork"],
    "object",
  );
  const general = integer(raw.generalDailyOvertimeSeconds, 0, 86400, "generalDailyOvertimeSeconds"),
    special =
      raw.specialDailyOvertimeSeconds === null
        ? null
        : integer(raw.specialDailyOvertimeSeconds, general, 86400, "specialDailyOvertimeSeconds");
  let employeeIds: readonly string[] | null = null;
  if (raw.employeeIds !== null) {
    if (!Array.isArray(raw.employeeIds) || raw.employeeIds.length === 0) return fail("employeeIds");
    const ids = raw.employeeIds.map(uuid);
    if (new Set(ids).size !== ids.length) return fail("duplicate employeeIds");
    employeeIds = Object.freeze(ids);
  }
  let holidayWork: AgreementConditions["holidayWork"] = null;
  if (raw.holidayWork !== null) {
    const holiday = object(raw.holidayWork, ["maxDaysPerMonth", "maxSecondsPerDay", "windows"], "holidayWork");
    const maxDaysPerMonth = integer(holiday.maxDaysPerMonth, 1, 31, "maxDaysPerMonth"),
      maxSecondsPerDay = integer(holiday.maxSecondsPerDay, 1, 86400, "maxSecondsPerDay");
    if (!Array.isArray(holiday.windows) || holiday.windows.length < 1 || holiday.windows.length > 8)
      return fail("windows");
    const windows = holiday.windows.map(window).toSorted((a, b) => a.start - b.start);
    for (let i = 1; i < windows.length; i++)
      if (windows[i]!.start < windows[i - 1]!.end) return fail("overlapping windows");
    holidayWork = Object.freeze({
      maxDaysPerMonth,
      maxSecondsPerDay,
      windows: Object.freeze(windows.map((w) => Object.freeze(w))),
    });
  }
  return Object.freeze({
    generalDailyOvertimeSeconds: general,
    specialDailyOvertimeSeconds: special,
    employeeIds,
    holidayWork,
  });
}
function union(intervals: readonly AgreementTimeWindow[]): AgreementTimeWindow[] {
  const result: { start: number; end: number }[] = [];
  for (const interval of intervals.toSorted((a, b) => a.start - b.start || a.end - b.end)) {
    const previous = result.at(-1);
    if (previous && interval.start <= previous.end) previous.end = Math.max(previous.end, interval.end);
    else result.push({ start: interval.start, end: interval.end });
  }
  return result;
}

/** Checks recorded work against company conditions; it neither authorises a special clause nor assesses statutory caps. */
export function evaluateAgreementConditions(input: EvaluateAgreementConditionsParams): AgreementConditionFinding[] {
  object(
    input,
    [
      "conditions",
      "employeeId",
      "periodStart",
      "days",
      "useSpecialDaily",
      "dailyOvertimeApplicable",
      "periodOvertimeSeconds",
    ],
    "evaluation",
  );
  const conditions = validateAgreementConditions(input.conditions),
    employeeId = uuid(input.employeeId);
  if (typeof input.periodStart !== "string" || !isValidLocalDate(input.periodStart)) return fail("periodStart");
  if (input.useSpecialDaily !== undefined && typeof input.useSpecialDaily !== "boolean") return fail("useSpecialDaily");
  if (input.dailyOvertimeApplicable !== undefined && typeof input.dailyOvertimeApplicable !== "boolean")
    return fail("dailyOvertimeApplicable");
  const periodOvertime =
    input.periodOvertimeSeconds === undefined
      ? 0
      : integer(input.periodOvertimeSeconds, 0, 93 * 86400, "periodOvertimeSeconds");
  const end = anniversaryAfterMonths(input.periodStart, 1);
  if (!Array.isArray(input.days)) return fail("days");
  const days = input.days
    .map((item: unknown) => {
      const day = object(item, ["date", "overtimeSeconds", "holidayIntervals"], "day");
      if (
        typeof day.date !== "string" ||
        !isValidLocalDate(day.date) ||
        day.date < input.periodStart ||
        day.date >= end
      )
        return fail("day.date outside monthly period");
      if (!Array.isArray(day.holidayIntervals)) return fail("holidayIntervals");
      return {
        date: day.date,
        overtimeSeconds: integer(day.overtimeSeconds, 0, 86400, "overtimeSeconds"),
        holidayIntervals: union(day.holidayIntervals.map(window)),
      };
    })
    .toSorted((a, b) => a.date.localeCompare(b.date));
  if (new Set(days.map((d) => d.date)).size !== days.length) return fail("duplicate day.date");
  const findings: AgreementConditionFinding[] = [];
  const finding = (code: AgreementConditionFindingCode, detail: Record<string, number | string>) =>
    findings.push({ code, severity: "violation", periodStart: input.periodStart, detail });
  if (
    conditions.employeeIds !== null &&
    !conditions.employeeIds.includes(employeeId) &&
    (periodOvertime > 0 || days.some((d) => d.overtimeSeconds > 0 || d.holidayIntervals.length > 0))
  )
    finding("agreement_employee_not_covered", { employeeId });
  const special = input.useSpecialDaily === true && conditions.specialDailyOvertimeSeconds !== null;
  const dailyLimit = special ? conditions.specialDailyOvertimeSeconds : conditions.generalDailyOvertimeSeconds;
  let holidayDays = 0;
  for (const day of days) {
    if (input.dailyOvertimeApplicable !== false && day.overtimeSeconds > dailyLimit)
      finding("daily_over_agreement", {
        date: day.date,
        overtimeSeconds: day.overtimeSeconds,
        limit: dailyLimit,
        limitKind: special ? "special" : "general",
      });
    if (day.holidayIntervals.length === 0) continue;
    holidayDays++;
    const holiday = conditions.holidayWork;
    if (holiday === null) {
      finding("holiday_work_not_permitted", { date: day.date });
      continue;
    }
    const seconds = day.holidayIntervals.reduce((sum, interval) => sum + interval.end - interval.start, 0);
    if (seconds > holiday.maxSecondsPerDay)
      finding("holiday_hours_over_agreement", { date: day.date, seconds, limit: holiday.maxSecondsPerDay });
    const inside = day.holidayIntervals.reduce(
      (sum, interval) =>
        sum +
        holiday.windows.reduce(
          (n, allowed) =>
            n + Math.max(0, Math.min(interval.end, allowed.end) - Math.max(interval.start, allowed.start)),
          0,
        ),
      0,
    );
    if (seconds > inside)
      finding("holiday_time_outside_agreement", { date: day.date, outsideSeconds: seconds - inside });
  }
  if (conditions.holidayWork && holidayDays > conditions.holidayWork.maxDaysPerMonth)
    finding("holiday_days_over_agreement", { count: holidayDays, limit: conditions.holidayWork.maxDaysPerMonth });
  return findings;
}
