import { parseLocalDate, type LocalDate } from "@kumibase/datetime";

import { HOLIDAY_COVERAGE, NATIONAL_HOLIDAYS } from "./national-holidays-data.ts";

export { HOLIDAY_COVERAGE } from "./national-holidays-data.ts";

/** 内閣府CSV由来の暦年索引。国民の祝日と労基法の法定休日を同一視しない。 */
export function isNationalHoliday(date: LocalDate): boolean {
  const { year, month, day } = parseLocalDate(date);
  if (date < HOLIDAY_COVERAGE.start || date > HOLIDAY_COVERAGE.end)
    throw new RangeError("national holiday data is unavailable for this date");
  return NATIONAL_HOLIDAYS[year]!.includes(month * 100 + day);
}
