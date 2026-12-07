import * as P from "@kumibase/platform-domain";

export type PayrollAbsenceFact = {
  id: string;
  kind: string;
  start: string;
  end: string;
  unit: "day" | "hours";
  secondsPerDay: number | null;
  paid: boolean;
  contractTreatment?: "unchanged" | "exclude" | "credit" | null;
  attendanceTreatment: "deemed" | "exclude" | "ordinary_absence";
};
const object = (raw: unknown): Record<string, unknown> => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new P.ValidationError("invalid_payroll_absence");
  return Object.fromEntries(Object.entries(raw));
};
const text = (raw: Record<string, unknown>, key: string): string => {
  const value = raw[key];
  if (typeof value !== "string") throw new P.ValidationError("invalid_payroll_absence");
  return value;
};

/** Snapshot facts only. Clipping does not infer working days, payable days, or wages. */
export function payrollAbsenceFacts(rawInput: unknown, period: { start: string; end: string }): PayrollAbsenceFact[] {
  const from = P.CalendarDate.of(period.start),
    to = P.CalendarDate.of(period.end),
    input = object(rawInput);
  if (to.isBefore(from)) throw new P.ValidationError("invalid_payroll_absence_period");
  // Pre-release legacy manifests did not capture absences. [] is not proof of no absence.
  if (!("absences" in input)) return [];
  if (!Array.isArray(input.absences)) throw new P.ValidationError("invalid_payroll_absence");
  const employeeId = input.employee === undefined ? null : P.EmployeeId.of(text(object(input.employee), "id")).value;
  const rows: PayrollAbsenceFact[] = [];
  const seen = new Set<string>();
  for (const value of input.absences) {
    const raw = object(value),
      id = P.requireUuid(text(raw, "id"), "absence_record_id");
    if (seen.has(id)) throw new P.ValidationError("duplicate_payroll_absence");
    seen.add(id);
    if (employeeId !== null && "employeeId" in raw && P.EmployeeId.of(text(raw, "employeeId")).value !== employeeId)
      throw new P.ValidationError("payroll_absence_employee_mismatch");
    if (raw.cancelledAt !== null) {
      if (typeof raw.cancelledAt !== "number") throw new P.ValidationError("invalid_payroll_absence");
      P.Timestamp.of(raw.cancelledAt);
      continue;
    }
    const start = P.CalendarDate.of(text(raw, "start")),
      end = P.CalendarDate.of(text(raw, "end"));
    if (end.isBefore(start)) throw new P.ValidationError("invalid_payroll_absence_period");
    const unit = P.requireOneOf(["day", "hours"] as const, text(raw, "unit"), "absence_unit");
    if (typeof raw.paid !== "boolean") throw new P.ValidationError("invalid_payroll_absence");
    let secondsPerDay: number | null = null;
    if (unit === "day") {
      if (raw.secondsPerDay !== null) throw new P.ValidationError("invalid_payroll_absence");
    } else {
      if (typeof raw.secondsPerDay !== "number") throw new P.ValidationError("invalid_payroll_absence");
      secondsPerDay = P.requireInteger(raw.secondsPerDay, "absence_seconds_per_day", 3600, 86400);
      if (secondsPerDay % 3600 !== 0) throw new P.ValidationError("invalid_payroll_absence");
    }
    const kind = P.requireText(text(raw, "kind"), "absence_kind", 60),
      attendanceTreatment = P.requireOneOf(
        ["deemed", "exclude", "ordinary_absence"] as const,
        text(raw, "attendanceTreatment"),
        "absence_attendance_treatment",
      );
    if (end.isBefore(from) || start.isAfter(to)) continue;
    let ownedStart = from.value,
      ownedEnd = to.value;
    if ("activeWorkplacePeriods" in input) {
      if (!Array.isArray(input.activeWorkplacePeriods)) throw new P.ValidationError("invalid_payroll_absence");
      const ranges = input.activeWorkplacePeriods
        .map((periodValue) => {
          const r = object(periodValue);
          return { start: P.CalendarDate.of(text(r, "start")).value, end: P.CalendarDate.of(text(r, "end")).value };
        })
        .filter((range) => range.start <= end.value && range.end >= start.value);
      if (ranges.length === 0) continue;
      if (ranges.length !== 1 || ranges[0]!.start > ranges[0]!.end)
        throw new P.ValidationError("invalid_payroll_absence");
      ownedStart = ranges[0]!.start > ownedStart ? ranges[0]!.start : ownedStart;
      ownedEnd = ranges[0]!.end < ownedEnd ? ranges[0]!.end : ownedEnd;
    }
    const treatment = raw.contractTreatment;
    if (
      treatment !== undefined &&
      treatment !== null &&
      treatment !== "unchanged" &&
      treatment !== "exclude" &&
      treatment !== "credit"
    )
      throw new P.ValidationError("invalid_payroll_absence");
    rows.push({
      id,
      kind,
      start: start.value < ownedStart ? ownedStart : start.value,
      end: end.value > ownedEnd ? ownedEnd : end.value,
      unit,
      secondsPerDay,
      paid: raw.paid,
      ...(treatment === undefined ? {} : { contractTreatment: treatment }),
      attendanceTreatment,
    });
  }
  return rows.toSorted((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
}
