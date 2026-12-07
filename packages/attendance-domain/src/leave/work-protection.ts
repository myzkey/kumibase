import { addDays, anniversaryAfterMonths, anniversaryAfterYears } from "@kumibase/datetime";
import { CalendarDate, ValidationError, requireText } from "@kumibase/platform-domain";
import type { TenantId, EmployeeId, UserId, Timestamp } from "@kumibase/platform-domain";

import type { AbsenceRecordId } from "./absence.ts";

export const WORK_RESTRICTION_KINDS = [
  "no_prescribed_overtime",
  "no_statutory_overtime",
  "no_holiday_work",
  "no_night_work",
  "overtime_24_150",
  "no_work",
] as const;
export type WorkRestrictionKind = (typeof WORK_RESTRICTION_KINDS)[number];
export const WORK_RESTRICTION_BASES = ["maternity", "childcare", "caregiving", "company"] as const;
export type WorkRestrictionBasis = (typeof WORK_RESTRICTION_BASES)[number];
export type FlexAbsenceTreatment = "unchanged" | "exclude" | "credit";
export type WorkRestriction = {
  kind: WorkRestrictionKind;
  basis: WorkRestrictionBasis;
  start: string;
  end: string;
  requestedOn: string;
  reference: string;
  childBirthDate: string | null;
  annualStart: string | null;
};
export type MaternityConditions = {
  dueDate: string;
  birthDate: string | null;
  multipleBirths: boolean;
  prenatalStart: string | null;
  requestedOn: string | null;
  earlyReturnDate: string | null;
  medicalDate: string | null;
  medicalReference: string | null;
  dutiesReference: string | null;
  paid: boolean;
  contractTreatment: FlexAbsenceTreatment;
};
export type WorkProtectionConditions = {
  reference: string;
  restrictions: readonly WorkRestriction[];
  maternity: MaternityConditions | null;
};
const invalid = () => new ValidationError("invalid_work_protection");
const obj = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  return { ...value };
};
const date = (value: unknown) => {
  if (typeof value !== "string") throw invalid();
  return CalendarDate.of(value).value;
};
const nullableDate = (value: unknown) => (value === null ? null : date(value));
const text = (value: unknown) => {
  if (typeof value !== "string") throw invalid();
  return requireText(value, "work_protection_reference", 1000);
};
const nullableText = (value: unknown) => (value === null ? null : text(value));
const boolean = (value: unknown) => {
  if (typeof value !== "boolean") throw invalid();
  return value;
};
export function flexAbsenceTreatment(value: unknown): FlexAbsenceTreatment {
  if (value !== "unchanged" && value !== "exclude" && value !== "credit") throw invalid();
  return value;
}
export function schoolStartsOn(birth: string): string {
  CalendarDate.of(birth);
  return `${Number(birth.slice(0, 4)) + (birth.slice(5) > "04-01" ? 7 : 6)}-04-01`;
}
/** MHLW: birth day belongs to prenatal leave; postpartum days 1..56, exception after day 42. */
export function maternityPeriod(value: MaternityConditions) {
  const actual = value.birthDate;
  const lastPrenatal = actual ?? value.dueDate;
  const prenatal = value.prenatalStart && value.prenatalStart <= lastPrenatal ? value.prenatalStart : null;
  const start = prenatal ?? (actual ? addDays(actual, 1) : null);
  const end = value.earlyReturnDate ? addDays(value.earlyReturnDate, -1) : addDays(lastPrenatal, 56);
  return {
    start,
    end,
    provisional: actual === null,
    earliestReturnDate: addDays(lastPrenatal, 43),
    ordinaryReturnDate: addDays(lastPrenatal, 57),
  };
}
export function workProtectionConditions(raw: unknown): WorkProtectionConditions {
  const value = obj(raw);
  const reference = text(value.reference);
  if (!Array.isArray(value.restrictions) || value.restrictions.length > 50) throw invalid();
  const restrictions = value.restrictions.map((rawItem: unknown): WorkRestriction => {
    const item = obj(rawItem);
    const kind = WORK_RESTRICTION_KINDS.find((k) => k === item.kind),
      basis = WORK_RESTRICTION_BASES.find((k) => k === item.basis);
    if (!kind || !basis) throw invalid();
    if (
      basis === "maternity" &&
      !(["no_statutory_overtime", "no_holiday_work", "no_night_work", "no_work"] as string[]).includes(kind)
    )
      throw invalid();
    if (
      (basis === "childcare" || basis === "caregiving") &&
      !(["no_prescribed_overtime", "no_night_work", "overtime_24_150"] as string[]).includes(kind)
    )
      throw invalid();
    const start = date(item.start),
      end = date(item.end),
      requestedOn = date(item.requestedOn);
    const childBirthDate = nullableDate(item.childBirthDate),
      annualStart = nullableDate(item.annualStart);
    if (end < start || requestedOn > start || end > addDays(anniversaryAfterYears(start, 2), -1)) throw invalid();
    if (basis === "childcare") {
      if (!childBirthDate || start < childBirthDate || end >= schoolStartsOn(childBirthDate)) throw invalid();
      if (kind === "no_prescribed_overtime" && start < "2025-04-01" && end >= anniversaryAfterYears(childBirthDate, 3))
        throw invalid();
    }
    if (
      kind === "overtime_24_150" &&
      (!annualStart || annualStart > start || end >= anniversaryAfterYears(annualStart, 1))
    )
      throw invalid();
    if (
      (basis === "childcare" || basis === "caregiving") &&
      end >= anniversaryAfterMonths(start, kind === "no_night_work" ? 6 : 12)
    )
      throw invalid();
    return Object.freeze({
      kind,
      basis,
      start,
      end,
      requestedOn,
      reference: text(item.reference),
      childBirthDate,
      annualStart,
    });
  });
  let maternity: MaternityConditions | null = null;
  if (value.maternity !== null) {
    const m = obj(value.maternity);
    maternity = {
      dueDate: date(m.dueDate),
      birthDate: nullableDate(m.birthDate),
      multipleBirths: boolean(m.multipleBirths),
      prenatalStart: nullableDate(m.prenatalStart),
      requestedOn: nullableDate(m.requestedOn),
      earlyReturnDate: nullableDate(m.earlyReturnDate),
      medicalDate: nullableDate(m.medicalDate),
      medicalReference: nullableText(m.medicalReference),
      dutiesReference: nullableText(m.dutiesReference),
      paid: boolean(m.paid),
      contractTreatment: flexAbsenceTreatment(m.contractTreatment),
    };
    if (
      maternity.prenatalStart &&
      (maternity.prenatalStart < addDays(maternity.dueDate, maternity.multipleBirths ? -97 : -41) ||
        !maternity.requestedOn ||
        maternity.requestedOn > maternity.prenatalStart)
    )
      throw invalid();
    if (
      maternity.earlyReturnDate &&
      (!maternity.birthDate ||
        maternity.earlyReturnDate < addDays(maternity.birthDate, 43) ||
        maternity.earlyReturnDate > addDays(maternity.birthDate, 56) ||
        !maternity.requestedOn ||
        maternity.requestedOn > maternity.earlyReturnDate ||
        !maternity.medicalDate ||
        maternity.medicalDate > maternity.earlyReturnDate ||
        maternity.medicalDate < maternity.birthDate ||
        !maternity.medicalReference ||
        !maternity.dutiesReference)
    )
      throw invalid();
    if (maternity.birthDate && maternity.birthDate < addDays(maternity.dueDate, -300)) throw invalid();
    if (
      maternity.birthDate &&
      restrictions.some((r) => r.basis === "maternity" && r.end >= anniversaryAfterYears(maternity!.birthDate!, 1))
    )
      throw invalid();
    Object.freeze(maternity);
  }
  return Object.freeze({ reference, restrictions: Object.freeze(restrictions), maternity });
}
export type WorkProtectionRecord = {
  tenantId: TenantId;
  employeeId: EmployeeId;
  version: number;
  conditions: WorkProtectionConditions;
  maternityAbsenceId: AbsenceRecordId | null;
  recordedBy: UserId;
  recordedAt: Timestamp;
};
export interface WorkProtectionRepository {
  latest(tenant: TenantId, employee: EmployeeId): Promise<WorkProtectionRecord | null>;
  history(tenant: TenantId, employee: EmployeeId): Promise<WorkProtectionRecord[]>;
  add(record: WorkProtectionRecord): void;
}
