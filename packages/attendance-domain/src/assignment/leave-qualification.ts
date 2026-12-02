import { ValidationError } from "@kumibase/platform-domain";

import type { LeaveGrantClass } from "../shared/values.ts";
/** A four-day week alone does not justify proportional leave. */
export class LeaveQualification {
  private constructor(
    readonly weeklySeconds: number,
    readonly weeklyWorkdays: number | null,
    readonly annualWorkdays: number | null,
    readonly minimumClass: "full" | "days1" | "days2" | "days3" | "days4",
  ) {}
  static of(input: {
    weeklySeconds: number;
    weeklyWorkdays: number | null;
    annualWorkdays: number | null;
  }): LeaveQualification {
    if (!Number.isSafeInteger(input.weeklySeconds) || input.weeklySeconds < 0 || input.weeklySeconds > 604800)
      throw new ValidationError("invalid_weekly_contract_seconds");
    if (
      input.weeklyWorkdays !== null &&
      (!Number.isInteger(input.weeklyWorkdays) || input.weeklyWorkdays < 1 || input.weeklyWorkdays > 7)
    )
      throw new ValidationError("invalid_weekly_workdays");
    if (
      input.annualWorkdays !== null &&
      (!Number.isInteger(input.annualWorkdays) || input.annualWorkdays < 1 || input.annualWorkdays > 366)
    )
      throw new ValidationError("invalid_annual_workdays");
    if (input.weeklyWorkdays === null && input.annualWorkdays === null)
      throw new ValidationError("leave_qualification_days_required");
    if (input.weeklyWorkdays !== null && input.annualWorkdays !== null)
      throw new ValidationError("leave_qualification_basis_conflict");
    let minimum: LeaveQualification["minimumClass"] = "full";
    if (input.weeklySeconds < 30 * 3600) {
      if (input.weeklyWorkdays !== null)
        minimum =
          input.weeklyWorkdays >= 5
            ? "full"
            : input.weeklyWorkdays === 4
              ? "days4"
              : input.weeklyWorkdays === 3
                ? "days3"
                : input.weeklyWorkdays === 2
                  ? "days2"
                  : "days1";
      else {
        const days = input.annualWorkdays!;
        if (days < 48) throw new ValidationError("leave_annual_days_expert_review_required");
        minimum = days >= 217 ? "full" : days >= 169 ? "days4" : days >= 121 ? "days3" : days >= 73 ? "days2" : "days1";
      }
    }
    return new LeaveQualification(input.weeklySeconds, input.weeklyWorkdays, input.annualWorkdays, minimum);
  }
  requireClass(value: LeaveGrantClass): void {
    if (value.value !== "full" && value.value !== this.minimumClass)
      throw new ValidationError("leave_grant_qualification_mismatch");
  }
}
