import { describe, expect, it } from "vitest";

import { absencePolicy } from "./absence.ts";

describe("法定休業と会社休暇の出勤率効果", () => {
  it("[LL-9.5] [AT-025] 無給の法定産前産後・育児・出生時育児・介護休業・労災療養もみなし出勤", () => {
    for (const kind of ["maternity", "childcare", "birth_childcare", "caregiving", "occupational_injury"]) {
      expect(absencePolicy(kind, "2026-04-01", { paid: false })).toMatchObject({
        kind,
        paid: false,
        attendanceTreatment: "deemed",
      });
    }
  });

  it("[LL-9.5] 使用者都合休業は、有給であっても年休率の分母から除外", () => {
    expect(absencePolicy("company_shutdown", "2026-04-01", { paid: true })).toMatchObject({
      paid: true,
      attendanceTreatment: "exclude",
    });
  });

  it("[LL-9.5] 看護等・介護休暇・生理・特別・私傷病は法定みなしと会社の上乗せを分ける", () => {
    for (const kind of ["child_nursing", "care_leave", "menstrual", "special", "personal_sickness"]) {
      expect(absencePolicy(kind, "2026-04-01", { paid: true }).attendanceTreatment).toBe("ordinary_absence");
      expect(absencePolicy(kind, "2026-04-01", { paid: false, companyDeemsAttendance: true }).attendanceTreatment).toBe(
        "deemed",
      );
    }
  });

  it("出生時育児休業の施行前・未知種別・不正日付を推測で認定しない", () => {
    expect(() => absencePolicy("birth_childcare", "2022-09-30", { paid: false })).toThrow(RangeError);
    expect(absencePolicy("birth_childcare", "2022-10-01", { paid: false }).attendanceTreatment).toBe("deemed");
    expect(() => absencePolicy("unknown", "2026-04-01", { paid: false })).toThrow(RangeError);
    expect(() => absencePolicy("maternity", "2026-02-30", { paid: false })).toThrow(RangeError);
  });
});
