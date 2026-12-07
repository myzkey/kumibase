import { eachDate, weekday } from "@kumibase/datetime";
import { describe, expect, it } from "vitest";

import { forecastFlexMonth, type FlexForecastInput } from "./flex-forecast.ts";

const H = 3600;
function example(): FlexForecastInput {
  const period = { start: "2026-04-01", end: "2026-04-30" };
  return {
    period,
    today: "2026-04-15",
    legalFrameSeconds: Math.floor((40 * H * 30) / 7),
    contractSeconds: 160 * H,
    standardDaySeconds: 8 * H,
    days: eachDate(period.start, period.end).map((date) => ({
      date,
      actualSeconds: date < "2026-04-15" && ![0, 6].includes(weekday(date)) ? 10 * H : 0,
      legalHoliday: weekday(date) === 0,
      scheduledHoliday: [0, 6].includes(weekday(date)),
      absent: false,
      paidLeaveSeconds: 0,
    })),
  };
}
const idle = (input: FlexForecastInput) =>
  input.days.filter((d) => d.date >= input.today).map((d) => ({ date: d.date, seconds: 0 }));
describe("one-month flex forecast", () => {
  it("keeps the standard-day fallback when all elapsed workdays lack records", () => {
    const input = example();
    input.days = input.days.map((day) => ({ ...day, actualSeconds: 0 }));
    const result = forecastFlexMonth(input);
    expect(result.paceBasis).toBe("standard_day");
    expect(result.paceSeconds).toBe(8 * H);
    expect(result.projectedActualSeconds).toBe(12 * 8 * H);
  });
  it.each(["absent", "paidLeave", "legalHoliday"])("rejects contradictory %s and worked time", (kind) => {
    const input = example();
    const day = input.days.find((d) => d.date === "2026-04-14")!;
    if (kind === "absent") day.absent = true;
    if (kind === "paidLeave") day.paidLeaveSeconds = 8 * H;
    if (kind === "legalHoliday") day.legalHoliday = true;
    expect(() => forecastFlexMonth(input)).toThrow(/records_require_review/);
  });
  it("projects workday pace before statutory overtime has accrued, instead of extrapolating zero overtime", () => {
    const input = example(),
      result = forecastFlexMonth(input);
    expect(result.actualSeconds).toBe(100 * H);
    expect(result.paceSeconds).toBe(10 * H);
    expect(result.projectedActualSeconds).toBe(220 * H);
    expect(result.projectedOvertimeSeconds).toBe(220 * H - Math.floor((40 * H * 30) / 7));
    expect(result.remainingContractSeconds).toBe(60 * H);
  });
  it("subtracts ongoing work from today's remaining default plan, preventing double counting", () => {
    const input = example();
    input.days.find((d) => d.date === input.today)!.actualSeconds = 5 * H;
    const result = forecastFlexMonth(input);
    expect(result.days.find((d) => d.date === input.today)!.plannedSeconds).toBe(5 * H);
    expect(result.projectedActualSeconds).toBe(220 * H);
  });
  it("lets a changed future plan reduce projected overtime without altering its input records", () => {
    const input = example(),
      before = structuredClone(input);
    const result = forecastFlexMonth({ ...input, plans: idle(input) });
    expect(result.projectedActualSeconds).toBe(100 * H);
    expect(result.projectedOvertimeSeconds).toBe(0);
    expect(result.projectedShortageSeconds).toBe(60 * H);
    expect(input).toEqual(before);
  });
  it("credits approved annual leave to the contract but never counts it as worked overtime", () => {
    const input = example();
    input.days.find((d) => d.date === "2026-04-16")!.paidLeaveSeconds = 8 * H;
    const result = forecastFlexMonth({ ...input, plans: idle(input) });
    expect(result.actualSeconds).toBe(100 * H);
    expect(result.futurePaidLeaveSeconds).toBe(8 * H);
    expect(result.remainingContractSeconds).toBe(52 * H);
    expect(result.projectedShortageSeconds).toBe(52 * H);
    expect(result.projectedOvertimeSeconds).toBe(0);
    expect(() => forecastFlexMonth({ ...input, plans: [{ date: "2026-04-16", seconds: H }] })).toThrow(/flex_forecast/);
  });
  it("uses standard daily hours on the first day, including short and leap-year February", () => {
    for (const end of ["2026-02-28", "2028-02-29", "2026-04-30", "2026-05-31"]) {
      const start = end.slice(0, 7) + "-01",
        dates = eachDate(start, end);
      const input = example();
      input.period = { start, end };
      input.today = start;
      input.legalFrameSeconds = Math.floor((40 * H * dates.length) / 7);
      input.days = dates.map((date) => ({
        date,
        actualSeconds: 0,
        paidLeaveSeconds: 0,
        legalHoliday: weekday(date) === 0,
        scheduledHoliday: [0, 6].includes(weekday(date)),
        absent: false,
      }));
      const result = forecastFlexMonth(input);
      expect(result.paceBasis).toBe("standard_day");
      expect(result.projectedActualSeconds).toBe(dates.filter((d) => ![0, 6].includes(weekday(d))).length * 8 * H);
      expect(result.legalFrameSeconds).toBe(Math.floor((40 * H * dates.length) / 7));
    }
  });
  it("uses half a workday for a half-day annual leave when calculating actual pace", () => {
    const input = example();
    const day = input.days.find((d) => d.date === "2026-04-14")!;
    day.paidLeaveSeconds = 4 * H;
    day.actualSeconds = 5 * H;
    expect(forecastFlexMonth(input).paceSeconds).toBe(10 * H);
  });
  it("normalises the pace across an 8-to-6-hour change without reducing the statutory frame", () => {
    const input = example();
    input.days = input.days.map((day) => ({ ...day, standardDaySeconds: day.date < "2026-04-15" ? 8 * H : 6 * H }));
    const result = forecastFlexMonth({ ...input, contractSeconds: 140 * H });
    expect(result.paceSeconds).toBe(10 * H);
    expect(result.days.find((d) => d.date === "2026-04-16")!.plannedSeconds).toBe(7.5 * H);
    expect(result.projectedActualSeconds).toBe(190 * H);
    expect(result.projectedOvertimeSeconds).toBe(190 * H - input.legalFrameSeconds);
    expect(result.contractSeconds).toBe(140 * H);
  });
  it("excludes suspension from pace and plans and resumes at reduced hours", () => {
    const input = example();
    input.days = input.days.map((day) => ({
      ...day,
      actualSeconds: 0,
      standardDaySeconds: 6 * H,
      suspended: day.date < "2026-04-16",
    }));
    const result = forecastFlexMonth({ ...input, contractSeconds: 66 * H });
    expect(result.paceBasis).toBe("standard_day");
    expect(result.days.find((d) => d.date === "2026-04-15")).toMatchObject({ editable: false, plannedSeconds: 0 });
    expect(result.days.find((d) => d.date === "2026-04-16")).toMatchObject({ editable: true, plannedSeconds: 6 * H });
    expect(result.projectedShortageSeconds).toBe(0);
    expect(() => forecastFlexMonth({ ...input, plans: [{ date: "2026-04-15", seconds: H }] })).toThrow(
      /plan_requires_review/,
    );
  });
  it("uses the date-specific standard for half-day leave and a full-period zero target", () => {
    const input = example();
    input.days = input.days.map((day) => ({ ...day, actualSeconds: 0, standardDaySeconds: 6 * H }));
    input.days.find((d) => d.date === "2026-04-16")!.paidLeaveSeconds = 3 * H;
    expect(forecastFlexMonth(input).days.find((d) => d.date === "2026-04-16")!.plannedSeconds).toBe(3 * H);
    const result = forecastFlexMonth({
      ...input,
      contractSeconds: 0,
      days: input.days.map((d) => Object.assign({}, d, { paidLeaveSeconds: 0, suspended: true })),
    });
    expect(result.projectedShortageSeconds).toBe(0);
    expect(result.projectedActualSeconds).toBe(0);
  });
  it("handles an ended settlement period without division by zero or future plans", () => {
    const input = example();
    input.today = "2026-05-01";
    const result = forecastFlexMonth(input);
    expect(result.remainingWorkdays).toBe(0);
    expect(result.projectedActualSeconds).toBe(result.actualSeconds);
  });
  it.each([
    [{ date: "2026-04-14", seconds: H }],
    [{ date: "2026-05-01", seconds: H }],
    [{ date: "2026-04-15", seconds: -1 }],
    [{ date: "2026-04-15", seconds: 86401 }],
    [{ date: "2026-04-15", seconds: 0.5 }],
    [
      { date: "2026-04-15", seconds: H },
      { date: "2026-04-15", seconds: H },
    ],
    [{ date: "2026-04-19", seconds: H }],
  ])("rejects invalid plan input %j", (...plans) => {
    expect(() => forecastFlexMonth({ ...example(), plans })).toThrow(/flex_forecast/);
  });
  it("rejects impossible records, duplicate days and future actual work", () => {
    const input = example();
    input.days.find((d) => d.date === "2026-04-16")!.actualSeconds = 1;
    expect(() => forecastFlexMonth(input)).toThrow(/flex_forecast/);
    const duplicate = example();
    duplicate.days = duplicate.days.map((day, index) => (index === 0 ? duplicate.days[1]! : day));
    expect(() => forecastFlexMonth(duplicate)).toThrow(/flex_forecast/);
  });
});

describe("multi-month projection", () => {
  it("keeps monthly 50-hour excess when the full settlement is below 40 hours", () => {
    const start = "2026-04-01",
      end = "2026-06-30";
    const days = eachDate(start, end).map((date) => ({
      date,
      actualSeconds: date <= "2026-04-30" ? 8 * 3600 : 0,
      paidLeaveSeconds: 0,
      legalHoliday: false,
      scheduledHoliday: false,
      absent: false,
    }));
    const result = forecastFlexMonth({
      period: { start, end },
      today: "2026-07-01",
      legalFrameSeconds: 40 * 3600 * 13,
      contractSeconds: 480 * 3600,
      standardDaySeconds: 8 * 3600,
      days,
      monthlyFrames: [
        { start, end: "2026-04-30", averageFrameSeconds: Math.floor((50 * 3600 * 30) / 7) },
        { start: "2026-05-01", end: "2026-05-31", averageFrameSeconds: Math.floor((50 * 3600 * 31) / 7) },
        { start: "2026-06-01", end, averageFrameSeconds: Math.floor((50 * 3600 * 30) / 7) },
      ],
    });
    expect(result.projectedOvertimeSeconds).toBe(240 * 3600 - Math.floor((50 * 3600 * 30) / 7));
    expect(result.projectedShortageSeconds).toBe(240 * 3600);
  });
});
