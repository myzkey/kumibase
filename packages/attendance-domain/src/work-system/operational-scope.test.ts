import { describe, it, expect } from "vitest";

import {
  DaySchedule,
  DayOfWeek,
  ClosingDay,
  FlexFrameBasis,
  SettlementMonths,
  WorkDuration,
} from "../shared/values.ts";
import { LegalHolidayRule } from "../work-rule/work-rule.ts";
import { requireOperationalRule, requireOperationalSystem } from "./operational-scope.ts";
import { WorkSystemDefinition } from "./work-system.ts";
const schedule = DaySchedule.of({ start: 32400, end: 64800, breakSeconds: 3600 });
describe("運用対象の資格ガード", () => {
  it("自動休憩控除と起算日不明の変形休日を拒否し、通常週休を受理", () => {
    const rule = {
      weekStart: DayOfWeek.of(1),
      closingDay: ClosingDay.endOfMonth(),
      autoDeductBreak: false,
      legalHoliday: LegalHolidayRule.weekday(DayOfWeek.of(0)),
    };
    expect(() => requireOperationalRule(rule)).not.toThrow();
    expect(() => requireOperationalRule({ ...rule, autoDeductBreak: true })).toThrow(/automatic_break/);
    expect(() => requireOperationalRule({ ...rule, legalHoliday: LegalHolidayRule.calendar() })).toThrow(
      /calendar_legal_holiday/,
    );
  });
  it("純計算の制度は維持し、運用capabilityと必要な標準時間を別検証", () => {
    const flex = WorkSystemDefinition.flexTime({
      settlementMonths: SettlementMonths.of(1),
      frameBasis: FlexFrameBasis.of("statutory"),
      contractSeconds: null,
    });
    expect(() => requireOperationalSystem(flex)).toThrow(/support_pending/);
    expect(() => requireOperationalSystem(flex, { workSystems: ["flex"] })).toThrow(/standard_day_required/);
    expect(() =>
      requireOperationalSystem(
        WorkSystemDefinition.flexTime({ ...flex.flex!, standardDaySeconds: WorkDuration.ofSeconds(28800) }),
        { workSystems: ["flex"] },
      ),
    ).not.toThrow();
    expect(() => requireOperationalSystem(WorkSystemDefinition.fixed(schedule))).not.toThrow();
  });
  it("曜日別の固定所定を変形時間制に変換せず保持する", () => {
    const weekdays = Array.from({ length: 7 }, (_, day) => ({
      day,
      schedule:
        day === 0 || day === 6
          ? null
          : day === 3
            ? DaySchedule.of({ start: 32400, end: 46800, breakSeconds: 0 })
            : schedule,
    }));
    const system = WorkSystemDefinition.fixed(schedule, weekdays);
    expect(system.kind.value).toBe("fixed");
    expect(system.scheduleOn(3)?.workSeconds).toBe(14400);
    expect(system.scheduleOn(0)).toBeNull();
    expect(() => WorkSystemDefinition.fixed(schedule, weekdays.slice(1))).toThrow(/invalid_fixed_weekdays/);
  });
});
