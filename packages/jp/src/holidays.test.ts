import { expect, it } from "vitest";

import { isNationalHoliday } from "./holidays.ts";

it("内閣府の即位・五輪による特例日を現在の固定祝日ルールから推測しない", () => {
  for (const date of ["2019-05-01", "2019-10-22", "2021-07-22", "2021-07-23", "2021-08-09"])
    expect(isNationalHoliday(date), date).toBe(true);
  for (const date of ["2021-07-19", "2021-08-11", "2021-10-11"]) expect(isNationalHoliday(date), date).toBe(false);
});
