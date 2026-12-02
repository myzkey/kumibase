import * as A from "@kumibase/attendance-domain";
import { expect, it } from "vitest";

import { requireHourlyLeaveConversion } from "./hourly-leave-conversion.ts";
const agreement = (hoursPerDay: number) =>
  A.HourlyLeaveAgreement.of({ reference: "確認済労使協定", yearStartMonthDay: "04-01", unitHours: 1, hoursPerDay });
const schedule = (seconds: number) => A.DaySchedule.of({ start: 32400, end: 32400 + seconds, breakSeconds: 0 });
it("所定7時間30分は1日8時間へ切り上げ、7時間と8時間の誤った協定を拒否する", () => {
  const fixed = A.WorkSystemDefinition.fixed(schedule(27000));
  expect(() => requireHourlyLeaveConversion(fixed, agreement(8))).not.toThrow();
  expect(() => requireHourlyLeaveConversion(fixed, agreement(7))).toThrow("hourly_leave_hours_mismatch");
  expect(() => requireHourlyLeaveConversion(A.WorkSystemDefinition.fixed(schedule(25200)), agreement(8))).toThrow(
    "hourly_leave_hours_mismatch",
  );
});
it("曜日別でも所定時間が同じなら換算でき、不同の平均やflex標準を推測しない", () => {
  const days = (different: boolean) =>
    Array.from({ length: 7 }, (_, day) => ({
      day,
      schedule: day === 0 || day === 6 ? null : schedule(day === 1 && different ? 14400 : 28800),
    }));
  expect(() =>
    requireHourlyLeaveConversion(A.WorkSystemDefinition.fixed(schedule(28800), days(false)), agreement(8)),
  ).not.toThrow();
  expect(() =>
    requireHourlyLeaveConversion(A.WorkSystemDefinition.fixed(schedule(28800), days(true)), agreement(8)),
  ).toThrow("hourly_leave_average_requires_review");
  expect(() =>
    requireHourlyLeaveConversion(
      A.WorkSystemDefinition.flexTime({
        settlementMonths: A.SettlementMonths.of(1),
        frameBasis: A.FlexFrameBasis.of("scheduled_days"),
        contractSeconds: null,
        standardDaySeconds: A.WorkDuration.ofHours(8),
      }),
      agreement(8),
    ),
  ).toThrow("hourly_leave_average_requires_review");
  expect(() => requireHourlyLeaveConversion(A.WorkSystemDefinition.monthlyVariable(), agreement(8))).toThrow(
    "hourly_leave_average_requires_review",
  );
  expect(() => requireHourlyLeaveConversion(A.WorkSystemDefinition.monthlyVariable(), null)).not.toThrow();
});

it("取得単位は切上げ後の換算値でなく実際の所定時間を超えない", () => {
  const fixed = A.WorkSystemDefinition.fixed(schedule(27000));
  expect(() =>
    requireHourlyLeaveConversion(
      fixed,
      A.HourlyLeaveAgreement.of({
        reference: "8h換算/8h取得単位",
        yearStartMonthDay: "04-01",
        hoursPerDay: 8,
        unitHours: 8,
      }),
    ),
  ).toThrow("hourly_leave_unit_exceeds_schedule");
  expect(() =>
    requireHourlyLeaveConversion(
      fixed,
      A.HourlyLeaveAgreement.of({
        reference: "8h換算/2h取得単位",
        yearStartMonthDay: "04-01",
        hoursPerDay: 8,
        unitHours: 2,
      }),
    ),
  ).not.toThrow();
});
