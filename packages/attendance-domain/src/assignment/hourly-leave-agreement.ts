import { CalendarDate, requireInteger, requireText, ValidationError } from "@kumibase/platform-domain";
export type HourlyLeaveAgreementInput = {
  reference: string;
  yearStartMonthDay: string;
  hoursPerDay: number;
  unitHours: number;
};
type HourlyLeaveAgreementValue = Omit<HourlyLeaveAgreementInput, "unitHours"> & { unitHours: number | null };
export class HourlyLeaveAgreement {
  private constructor(readonly value: Readonly<HourlyLeaveAgreementValue>) {}
  static of(input: HourlyLeaveAgreementInput): HourlyLeaveAgreement {
    return HourlyLeaveAgreement.restore({
      ...input,
      unitHours: requireInteger(input.unitHours, "hourly_leave_unit_hours", 1, 24),
    });
  }
  private static restore(input: HourlyLeaveAgreementValue): HourlyLeaveAgreement {
    if (!/^\d{2}-\d{2}$/.test(input.yearStartMonthDay)) throw new ValidationError("invalid_hourly_leave_year_start");
    try {
      CalendarDate.of(`2001-${input.yearStartMonthDay}`);
    } catch {
      throw new ValidationError("invalid_hourly_leave_year_start");
    }
    return new HourlyLeaveAgreement(
      Object.freeze({
        reference: requireText(input.reference, "hourly_leave_agreement_reference", 1000),
        yearStartMonthDay: input.yearStartMonthDay,
        hoursPerDay: requireInteger(input.hoursPerDay, "hourly_leave_hours_per_day", 1, 24),
        unitHours: input.unitHours,
      }),
    );
  }
  static parse(raw: string): HourlyLeaveAgreement {
    const value: unknown = JSON.parse(raw);
    if (
      !value ||
      typeof value !== "object" ||
      !("reference" in value) ||
      typeof value.reference !== "string" ||
      !("yearStartMonthDay" in value) ||
      typeof value.yearStartMonthDay !== "string" ||
      !("hoursPerDay" in value) ||
      typeof value.hoursPerDay !== "number"
    )
      throw new ValidationError("invalid_hourly_leave_agreement");
    const rawUnit = "unitHours" in value ? value.unitHours : null;
    if (rawUnit !== null && typeof rawUnit !== "number") throw new ValidationError("invalid_hourly_leave_agreement");
    return HourlyLeaveAgreement.restore({
      reference: value.reference,
      yearStartMonthDay: value.yearStartMonthDay,
      hoursPerDay: value.hoursPerDay,
      unitHours: rawUnit === null ? null : requireInteger(rawUnit, "hourly_leave_unit_hours", 1, 24),
    });
  }
  toJSON(): Readonly<HourlyLeaveAgreementValue> {
    return this.value;
  }
  get reference(): string {
    return this.value.reference;
  }
  get yearStartMonthDay(): string {
    return this.value.yearStartMonthDay;
  }
  get hoursPerDay(): number {
    return this.value.hoursPerDay;
  }
  get unitHours(): number | null {
    return this.value.unitHours;
  }
}
