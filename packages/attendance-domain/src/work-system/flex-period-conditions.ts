import { eachDate } from "@kumibase/datetime";
import { CalendarDate, ValidationError, requireText } from "@kumibase/platform-domain";
import type { EmployeeId, TenantId, WorkplaceId, UserId, Timestamp } from "@kumibase/platform-domain";

export type FlexPeriodSegment = { start: string; end: string; standardDaySeconds: number; suspended: boolean };
export type FlexPeriodConditions = {
  start: string;
  end: string;
  contractSeconds: number;
  reference: string;
  segments: readonly FlexPeriodSegment[];
};
/** Explicit agreed period total; never infer a contractual reduction from actual absence or shorter punches. */
export function flexPeriodConditions(raw: unknown): FlexPeriodConditions {
  const invalid = () => new ValidationError("invalid_flex_period_conditions");
  if (
    !raw ||
    typeof raw !== "object" ||
    !("start" in raw) ||
    typeof raw.start !== "string" ||
    !("end" in raw) ||
    typeof raw.end !== "string" ||
    !("contractSeconds" in raw) ||
    typeof raw.contractSeconds !== "number" ||
    !("reference" in raw) ||
    typeof raw.reference !== "string" ||
    !("segments" in raw) ||
    !Array.isArray(raw.segments)
  )
    throw invalid();
  CalendarDate.of(raw.start);
  CalendarDate.of(raw.end);
  const dayCount = (Date.parse(raw.end) - Date.parse(raw.start)) / 86400000 + 1;
  if (dayCount < 28 || dayCount > 31) throw invalid();
  const dates = eachDate(raw.start, raw.end);
  if (
    dates.length < 28 ||
    dates.length > 31 ||
    !Number.isSafeInteger(raw.contractSeconds) ||
    raw.contractSeconds < 0 ||
    raw.contractSeconds > 160 * 3600 ||
    !raw.segments.length ||
    raw.segments.length > 31
  )
    throw invalid();
  const segments: FlexPeriodSegment[] = [];
  for (const item of raw.segments) {
    const s: unknown = item;
    if (
      !s ||
      typeof s !== "object" ||
      !("start" in s) ||
      typeof s.start !== "string" ||
      !("end" in s) ||
      typeof s.end !== "string" ||
      !("standardDaySeconds" in s) ||
      typeof s.standardDaySeconds !== "number" ||
      !("suspended" in s) ||
      typeof s.suspended !== "boolean"
    )
      throw invalid();
    const start = CalendarDate.of(s.start),
      end = CalendarDate.of(s.end);
    if (
      end.isBefore(start) ||
      s.start !== (segments.length ? CalendarDate.of(segments.at(-1)!.end).plusDays(1).value : raw.start) ||
      s.end > raw.end ||
      !Number.isSafeInteger(s.standardDaySeconds) ||
      s.standardDaySeconds < 60 ||
      s.standardDaySeconds > 86400 ||
      s.standardDaySeconds % 60 !== 0
    )
      throw invalid();
    segments.push(
      Object.freeze({ start: s.start, end: s.end, standardDaySeconds: s.standardDaySeconds, suspended: s.suspended }),
    );
  }
  if (segments.at(-1)!.end !== raw.end || (segments.every((s) => s.suspended) && raw.contractSeconds !== 0))
    throw invalid();
  return Object.freeze({
    start: raw.start,
    end: raw.end,
    contractSeconds: raw.contractSeconds,
    reference: requireText(raw.reference, "flex_period_reference", 1000),
    segments: Object.freeze(segments),
  });
}
export function flexSegmentOn(conditions: FlexPeriodConditions | null, date: string) {
  return conditions?.segments.find((s) => s.start <= date && s.end >= date) ?? null;
}
export type FlexPeriodConditionsRecord = {
  tenantId: TenantId;
  employeeId: EmployeeId;
  workplaceId: WorkplaceId;
  month: string;
  version: number;
  conditions: FlexPeriodConditions | null;
  reviewedBy: UserId;
  reviewedAt: Timestamp;
};
export interface FlexPeriodConditionsRepository {
  find(
    tenant: TenantId,
    employee: EmployeeId,
    workplace: WorkplaceId,
    month: string,
  ): Promise<FlexPeriodConditionsRecord | null>;
  listLatest(tenant: TenantId, employee: EmployeeId): Promise<FlexPeriodConditionsRecord[]>;
  add(record: FlexPeriodConditionsRecord): void;
}
