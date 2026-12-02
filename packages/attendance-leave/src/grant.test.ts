import { createJpRules } from "@kumibase/jp";
import { describe, expect, it } from "vitest";

import { attendanceRate, scheduleGrants } from "./index.ts";

describe("年次有給休暇の境界", () => {
  const leaveRules = createJpRules({ sme: false, specialMeasureWorkplace: false }).annualLeave;

  it("[LL-9.2] 比例付与の各区分の日数", () => {
    const days = (grantClass: "days4" | "days2" | "days1") =>
      scheduleGrants({
        hireDate: "2020-04-01",
        method: { kind: "hire_date" },
        grantClass,
        rules: leaveRules,
        until: "2026-12-31",
      }).map((g) => g.days);
    expect(days("days4")).toEqual([7, 8, 9, 10, 12, 13, 15]);
    expect(days("days2")).toEqual([3, 4, 4, 5, 6, 6, 7]);
    expect(days("days1")).toEqual([1, 2, 2, 2, 3, 3, 3]);
  });

  it("[LL-9.4] 6か月経過日と基準日が同じ日でも二重に付与しない", () => {
    const g = scheduleGrants({
      hireDate: "2025-10-01",
      method: { kind: "fixed_date", monthDay: "04-01" },
      grantClass: "full",
      rules: leaveRules,
      until: "2027-12-31",
    });
    expect(g.map((x) => [x.date, x.days])).toEqual([
      ["2026-04-01", 10],
      ["2027-04-01", 11],
    ]);
  });
});

describe("付与の予定", () => {
  const LARGE = createJpRules({ sme: false, specialMeasureWorkplace: false }).annualLeave;
  it("[LL-9.1] 雇入れから6か月、以降1年ごとに法定の日数", () => {
    const g = scheduleGrants({
      hireDate: "2020-04-01",
      method: { kind: "hire_date" },
      grantClass: "full",
      rules: LARGE,
      until: "2027-12-31",
    });
    expect(g.map((x) => [x.date, x.days])).toEqual([
      ["2020-10-01", 10],
      ["2021-10-01", 11],
      ["2022-10-01", 12],
      ["2023-10-01", 14],
      ["2024-10-01", 16],
      ["2025-10-01", 18],
      ["2026-10-01", 20],
      ["2027-10-01", 20],
    ]);
    expect(g[0]!.expiresOn).toBe("2022-10-01");
    expect(g[0]!.attendancePeriod).toEqual({ start: "2020-04-01", end: "2020-09-30" });
  });

  it("[LL-9.3] 応当日が無いときは翌月1日に付与する", () => {
    const g = scheduleGrants({
      hireDate: "2025-08-31",
      method: { kind: "hire_date" },
      grantClass: "full",
      rules: LARGE,
      until: "2026-12-31",
    });
    expect(g[0]!.date).toBe("2026-03-01");
  });

  it("[LL-9.2] 比例付与(週3日)", () => {
    const g = scheduleGrants({
      hireDate: "2020-04-01",
      method: { kind: "hire_date" },
      grantClass: "days3",
      rules: LARGE,
      until: "2027-12-31",
    });
    expect(g.map((x) => x.days)).toEqual([5, 6, 6, 8, 9, 10, 11, 11]);
  });

  it("[LL-9.4] 基準日方式は2回目から基準日に前倒しで付与する", () => {
    const g = scheduleGrants({
      hireDate: "2025-04-01",
      method: { kind: "fixed_date", monthDay: "04-01" },
      grantClass: "full",
      rules: LARGE,
      until: "2027-12-31",
    });
    expect(g.map((x) => [x.date, x.days])).toEqual([
      ["2025-10-01", 10],
      ["2026-04-01", 11],
      ["2027-04-01", 12],
    ]);
    expect(g[1]!.attendancePeriod).toEqual({ start: "2025-10-01", end: "2026-03-31" });
  });

  it("[LL-9.4] 2月29日は基準日にできない", () => {
    expect(() =>
      scheduleGrants({
        hireDate: "2025-04-01",
        method: { kind: "fixed_date", monthDay: "02-29" },
        grantClass: "full",
        rules: LARGE,
        until: "2027-12-31",
      }),
    ).toThrow(RangeError);
  });
});

describe("出勤率", () => {
  it("同じ出勤日を重複入力して8割へ水増しする全労働日を拒否する", () => {
    expect(() =>
      attendanceRate({
        requirement: { numerator: 4, denominator: 5 },
        workdays: ["2026-04-01", "2026-04-01", "2026-04-01", "2026-04-01", "2026-04-02"],
        attended: new Set(["2026-04-01"]),
      }),
    ).toThrow(/duplicate attendance workday/);
  });
  const LARGE = createJpRules({ sme: false, specialMeasureWorkplace: false }).annualLeave;
  const EIGHTY_PERCENT = LARGE.on("2026-04-01").minimumAttendanceRate;
  it("[LL-9.5] 年休などは出勤とみなし、使用者の責めによる休業日は分母から除く", () => {
    const workdays = Array.from({ length: 10 }, (_, i) => `2026-04-${String(i + 1).padStart(2, "0")}`);
    const r = attendanceRate({
      requirement: EIGHTY_PERCENT,
      workdays,
      attended: new Set(workdays.slice(0, 6)),
      deemedAttended: new Set([workdays[6]!]),
      excluded: new Set([workdays[9]!]),
    });
    expect(r).toMatchObject({ workdays: 9, attended: 7, meetsRequirement: false });
    expect(
      attendanceRate({
        requirement: EIGHTY_PERCENT,
        workdays: workdays.slice(0, 5),
        attended: new Set(workdays.slice(0, 4)),
      }).meetsRequirement,
    ).toBe(true);
  });
});

it("付与日時点の雇用区分で日数を決め、条件変更を過去へ遡及しない", () => {
  const rules = createJpRules({ sme: true, specialMeasureWorkplace: false }).annualLeave;
  const grants = scheduleGrants({
    hireDate: "2024-04-01",
    method: { kind: "hire_date" },
    grantClass: "days3",
    grantClassOn: (date) => (date < "2026-04-01" ? "full" : "days3"),
    rules,
    until: "2026-10-01",
  });
  expect(grants.map((grant) => ({ date: grant.date, days: grant.days }))).toEqual([
    { date: "2024-10-01", days: 10 },
    { date: "2025-10-01", days: 11 },
    { date: "2026-10-01", days: 6 },
  ]);
});
