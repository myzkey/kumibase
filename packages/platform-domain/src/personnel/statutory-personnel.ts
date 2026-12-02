import { ValidationError } from "../shared/errors.ts";
import { CalendarDate } from "../shared/values.ts";
export type StatutoryPersonnelInput = {
  careerHistory: string | null;
  workDescription: string | null;
  deathDate: string | null;
  deathCause: string | null;
};
function detailsText(raw: string, field: string, max: number): string {
  const value = raw.trim().normalize("NFC").replaceAll("\r\n", "\n");
  // 他の業務テキストと同じく、保存上限はUnicodeコードポイント数。
  let count = 0;
  for (const c of value) {
    count++;
    const cp = c.codePointAt(0)!;
    if ((cp < 32 && cp !== 9 && cp !== 10) || (cp >= 127 && cp <= 159)) throw new ValidationError(`invalid_${field}`);
  }
  if (!value || count > max) throw new ValidationError(`invalid_${field}`);
  return value;
}
/** Sensitive register fields are encrypted together by the persistence adapter. */
export class StatutoryPersonnelDetails {
  private constructor(readonly value: Readonly<StatutoryPersonnelInput>) {}
  static of(input: StatutoryPersonnelInput): StatutoryPersonnelDetails {
    const careerHistory =
      input.careerHistory === null ? null : detailsText(input.careerHistory, "career_history", 2000);
    const workDescription =
      input.workDescription === null ? null : detailsText(input.workDescription, "work_description", 2000);
    const deathDate = input.deathDate === null ? null : CalendarDate.of(input.deathDate).value;
    const deathCause = input.deathCause === null ? null : detailsText(input.deathCause, "death_cause", 1000);
    if ((deathDate === null) !== (deathCause === null)) throw new ValidationError("death_details_incomplete");
    return new StatutoryPersonnelDetails(Object.freeze({ careerHistory, workDescription, deathDate, deathCause }));
  }
  static parse(raw: string): StatutoryPersonnelDetails {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") throw new ValidationError("invalid_statutory_details");
    const fields: Record<string, unknown> = Object.fromEntries(Object.entries(value));
    const text = (key: string): string | null => {
      const item = fields[key];
      if (item === null || typeof item === "string") return item;
      throw new ValidationError("invalid_statutory_details");
    };
    return StatutoryPersonnelDetails.of({
      careerHistory: text("careerHistory"),
      workDescription: text("workDescription"),
      deathDate: text("deathDate"),
      deathCause: text("deathCause"),
    });
  }
  toJSON(): Readonly<StatutoryPersonnelInput> {
    return this.value;
  }
}
