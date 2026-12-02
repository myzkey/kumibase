import { describe, it, expect } from "vitest";

import { LeaveGrantClass } from "../shared/values.ts";
import { LeaveQualification } from "./leave-qualification.ts";
describe("年休比例付与の資格", () => {
  it("通常/比例の全段階で1秒・1日の境界をまたいだ不足付与を許さない", () => {
    // MHLW FAQ table: https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/koyou_roudou/roudoukijun/faq/kijyunhou_6_00001.html
    for (const [days, kind] of [
      [48, "days1"],
      [72, "days1"],
      [73, "days2"],
      [120, "days2"],
      [121, "days3"],
      [168, "days3"],
      [169, "days4"],
      [216, "days4"],
      [217, "full"],
    ] as const) {
      expect(
        LeaveQualification.of({ weeklySeconds: 30 * 3600 - 1, weeklyWorkdays: null, annualWorkdays: days })
          .minimumClass,
      ).toBe(kind);
      expect(
        LeaveQualification.of({ weeklySeconds: 30 * 3600, weeklyWorkdays: null, annualWorkdays: days }).minimumClass,
      ).toBe("full");
    }
    for (const weeklyWorkdays of [1, 2, 3, 4])
      expect(
        LeaveQualification.of({ weeklySeconds: 30 * 3600 - 1, weeklyWorkdays, annualWorkdays: null }).minimumClass,
      ).toBe(`days${weeklyWorkdays}`);
    expect(
      LeaveQualification.of({ weeklySeconds: 25 * 3600, weeklyWorkdays: 5, annualWorkdays: null }).minimumClass,
    ).toBe("full");
  });
  it("週4日でも30時間以上は通常付与、30時間未満だけ比例とする", () => {
    const make = (hours: number) =>
      LeaveQualification.of({ weeklySeconds: hours * 3600, weeklyWorkdays: 4, annualWorkdays: null });
    expect(() => make(32).requireClass(LeaveGrantClass.of("days4"))).toThrow(/leave_grant_qualification_mismatch/);
    expect(() => make(30).requireClass(LeaveGrantClass.of("days4"))).toThrow(/leave_grant_qualification_mismatch/);
    expect(() => make(29).requireClass(LeaveGrantClass.of("days4"))).not.toThrow();
    expect(() => make(29).requireClass(LeaveGrantClass.of("full"))).not.toThrow();
  });
  it("年所定日数の境界は独立した法定表に沿って判定する", () => {
    const rows: [[number, string], [number, string], [number, string], [number, string], [number, string]] = [
      [72, "days1"],
      [73, "days2"],
      [121, "days3"],
      [169, "days4"],
      [217, "full"],
    ];
    for (const [annualWorkdays, minimumClass] of rows)
      expect(
        LeaveQualification.of({ weeklySeconds: 20 * 3600, weeklyWorkdays: null, annualWorkdays }).minimumClass,
      ).toBe(minimumClass);
    expect(() => LeaveQualification.of({ weeklySeconds: 20 * 3600, weeklyWorkdays: null, annualWorkdays: 47 })).toThrow(
      /expert_review/,
    );
  });
});
