import { CalendarDate } from "@kumibase/platform-domain";
import { describe, expect, it } from "vitest";

import { ClosingDay, PayrollMonth, SettlementMonths, FlexFrameBasis, WorkDuration } from "../shared/values.ts";
import { flexSettlementWindow } from "./flex-settlement.ts";
const flex = {
  settlementMonths: SettlementMonths.of(3),
  frameBasis: FlexFrameBasis.of("statutory"),
  contractSeconds: WorkDuration.ofSeconds(480 * 3600),
  operationReview: {
    agreementReference: "協定",
    rulesReference: "規則",
    autonomousStartEnd: true as const,
    noCarry: true as const,
    settlementAnchorDate: "2026-04-01",
    agreementFiledOn: "2026-03-31",
    partialPeriodMethod: "calendar_days" as const,
  },
};
const window = (month: string, hire = "2026-01-01", retire: string | null = null) =>
  flexSettlementWindow(
    flex,
    PayrollMonth.of(month),
    ClosingDay.endOfMonth(),
    CalendarDate.of("2026-04-01"),
    CalendarDate.of(hire),
    retire ? CalendarDate.of(retire) : null,
  );
describe("flex settlement boundaries", () => {
  it("keeps the agreed anchor when someone joins in the second month", () => {
    const value = window("2026-05", "2026-05-15");
    expect(value.index).toBe(1);
    expect(value.activeIndex).toBe(0);
    expect(value.activeMonths).toBe(2);
    expect(value.activeDays).toBe(17);
    expect(value.contribution).toBe(160 * 3600);
    expect(value.period.start.value).toBe("2026-04-01");
  });
  it("settles on early retirement and starts the next cycle independently", () => {
    expect(window("2026-05", "2026-01-01", "2026-05-20")).toMatchObject({
      activeMonths: 2,
      activeIndex: 1,
      activeDays: 20,
      partial: true,
    });
    expect(window("2026-07")).toMatchObject({ index: 0, activeIndex: 0, activeMonths: 3 });
  });
  it("prorates a partial multi-month contract over the complete settlement calendar and preserves integer seconds", () => {
    const may = window("2026-05", "2026-05-15"),
      june = window("2026-06", "2026-05-15");
    expect(may.contractContribution + june.contractContribution).toBe(Math.floor((480 * 3600 * 47) / 91));
    const mid = flexSettlementWindow(
      {
        ...flex,
        operationReview: {
          ...flex.operationReview,
          settlementAnchorDate: "2026-03-21",
          agreementFiledOn: "2026-03-20",
        },
      },
      PayrollMonth.of("2026-05"),
      ClosingDay.of(20),
      CalendarDate.of("2026-03-21"),
      CalendarDate.of("2026-04-10"),
      CalendarDate.of("2026-05-05"),
    );
    expect(mid.period.start.value).toBe("2026-03-21");
    expect(mid.activeStart.value).toBe("2026-04-10");
    expect(mid.activeEnd.value).toBe("2026-05-05");
    expect(mid.activeMonths).toBe(2);
  });
  it("does not accept a misaligned multi-month anchor", () =>
    expect(() =>
      flexSettlementWindow(
        { ...flex, operationReview: { ...flex.operationReview, settlementAnchorDate: "2026-04-02" } },
        PayrollMonth.of("2026-05"),
        ClosingDay.endOfMonth(),
        CalendarDate.of("2026-04-01"),
        CalendarDate.of("2026-01-01"),
        null,
      ),
    ).toThrow("flex_anchor_not_period_start"));
});
