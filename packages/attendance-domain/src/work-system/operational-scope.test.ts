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
import { requireFlexForecastPeriod, requireOperationalRule, requireOperationalSystem } from "./operational-scope.ts";
import { WorkSystemDefinition } from "./work-system.ts";
const schedule = DaySchedule.of({ start: 32400, end: 64800, breakSeconds: 3600 });
describe("運用対象の資格ガード", () => {
  const reviewedFlex = () =>
    WorkSystemDefinition.flexTime({
      settlementMonths: SettlementMonths.of(1),
      frameBasis: FlexFrameBasis.of("statutory"),
      contractSeconds: WorkDuration.ofSeconds(160 * 3600),
      standardDaySeconds: WorkDuration.ofSeconds(8 * 3600),
      operationReview: {
        agreementReference: "労使協定第1版",
        rulesReference: "就業規則第10条",
        autonomousStartEnd: true,
        noCarry: true,
      },
    });
  it("複数月清算は起算日と届出の確認を必要とする", () => {
    const flex = reviewedFlex();
    expect(() => requireOperationalSystem(flex)).not.toThrow();
    for (const months of [2, 3])
      expect(() =>
        requireOperationalSystem(
          WorkSystemDefinition.flexTime({ ...flex.flex!, settlementMonths: SettlementMonths.of(months) }),
        ),
      ).toThrow(/flex_multimonth_review_required/);
    expect(() =>
      requireOperationalSystem(
        WorkSystemDefinition.flexTime({ ...flex.flex!, contractSeconds: WorkDuration.ofSeconds(160 * 3600 + 1) }),
      ),
    ).toThrow(/flex_contract_profile_required/);
    expect(() =>
      requireOperationalSystem(
        WorkSystemDefinition.flexTime({ ...flex.flex!, standardDaySeconds: WorkDuration.ofSeconds(28801) }),
      ),
    ).toThrow(/flex_standard_day_whole_minutes/);
    const { operationReview: _review, ...legacy } = flex.flex!;
    expect(() => requireOperationalSystem(WorkSystemDefinition.flexTime(legacy))).toThrow(
      /flex_operation_review_required/,
    );
  });
  it("期間途中の入退社を予測対象へ含めない", () => {
    const period = { start: "2026-04-01", end: "2026-04-30", hireDate: "2026-04-01", retireDate: "2026-04-30" };
    expect(() => requireFlexForecastPeriod(reviewedFlex(), period)).not.toThrow();
    expect(() => requireFlexForecastPeriod(reviewedFlex(), { ...period, hireDate: "2026-04-02" })).toThrow(
      /flex_partial_period/,
    );
    expect(() => requireFlexForecastPeriod(reviewedFlex(), { ...period, retireDate: "2026-04-29" })).toThrow(
      /flex_partial_period/,
    );
  });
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
    expect(() => requireOperationalSystem(flex)).toThrow(/flex_contract_profile_required/);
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
