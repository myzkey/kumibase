import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { HOLIDAY_COVERAGE, isNationalHoliday } from "./holidays.ts";
import { NATIONAL_HOLIDAY_SOURCE } from "./national-holidays-data.ts";
import { createJpRules } from "./providers.ts";

describe("一次資料からの法令データ", () => {
  it("内閣府の固定CSV全行と、全対象日の真偽を独立したDate走査で照合する", () => {
    const csv = readFileSync(new URL("../data/national-holidays.csv", import.meta.url));
    expect(createHash("sha256").update(csv).digest("hex")).toBe(NATIONAL_HOLIDAY_SOURCE.sha256);
    const rows = new TextDecoder("shift_jis").decode(csv).trim().split(/\r?\n/).slice(1);
    const official = new Set(
      rows.map((line) => {
        const [date] = line.split(",");
        const [year, month, day] = date!.split("/");
        return `${year}-${month!.padStart(2, "0")}-${day!.padStart(2, "0")}`;
      }),
    );
    expect(official.size).toBe(1067);
    expect(NATIONAL_HOLIDAY_SOURCE.rows).toBe(official.size);
    for (
      let milliseconds = Date.parse(`${HOLIDAY_COVERAGE.start}T00:00:00Z`);
      milliseconds <= Date.parse(`${HOLIDAY_COVERAGE.end}T00:00:00Z`);
      milliseconds += 86400000
    ) {
      const date = new Date(milliseconds).toISOString().slice(0, 10);
      expect(isNationalHoliday(date), date).toBe(official.has(date));
    }
    for (const date of ["1954-12-31", "2028-01-01", "2026-02-30"])
      expect(() => isNationalHoliday(date)).toThrow(RangeError);
  });
  // 厚労省FAQ 表1/表2を通常→週4→週3→週2→週1の順で検証する。実装は回次方向の表。
  it.each([
    ["full", [10, 11, 12, 14, 16, 18, 20]],
    ["days4", [7, 8, 9, 10, 12, 13, 15]],
    ["days3", [5, 6, 6, 8, 9, 10, 11]],
    ["days2", [3, 4, 4, 5, 6, 6, 7]],
    ["days1", [1, 2, 2, 2, 3, 3, 3]],
  ] as const)("厚労省の付与表 %s の7回分", (key, days) => {
    expect(
      createJpRules({ sme: true, specialMeasureWorkplace: false }).annualLeave.on("2026-12-01").grantTable[key],
    ).toEqual(days);
  });
});
