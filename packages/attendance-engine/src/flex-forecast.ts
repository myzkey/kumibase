import { eachDate, parseLocalDate, type Period } from "@kumibase/datetime";

export type FlexForecastDay = {
  date: string;
  standardDaySeconds?: number;
  suspended?: boolean;
  /** Actual work within this calendar day, excluding statutory-holiday time. */
  actualSeconds: number;
  paidLeaveSeconds: number;
  legalHoliday: boolean;
  scheduledHoliday: boolean;
  absent: boolean;
};
export type FlexForecastPlan = { date: string; seconds: number };
export type FlexForecastInput = {
  period: Period;
  today: string;
  legalFrameSeconds: number;
  contractSeconds: number;
  standardDaySeconds: number;
  days: readonly FlexForecastDay[];
  plans?: readonly FlexForecastPlan[];
};
export type FlexForecastResult = {
  actualSeconds: number;
  paidLeaveSeconds: number;
  futurePaidLeaveSeconds: number;
  legalFrameSeconds: number;
  contractSeconds: number;
  remainingContractSeconds: number;
  remainingLegalFrameSeconds: number;
  projectedActualSeconds: number;
  projectedOvertimeSeconds: number;
  projectedShortageSeconds: number;
  projectedContractExcessSeconds: number;
  paceSeconds: number;
  paceBasis: "actual_workdays" | "standard_day";
  remainingWorkdays: number;
  days: (FlexForecastDay & {
    standardDaySeconds: number;
    suspended: boolean;
    plannedSeconds: number;
    editable: boolean;
  })[];
};

const quantity = (n: number, max: number) => {
  if (!Number.isSafeInteger(n) || n < 0 || n > max) throw new RangeError("invalid_flex_forecast_quantity");
};

/** Read-only estimate. Paid leave credits the contract, never statutory overtime. */
export function forecastFlexMonth(input: FlexForecastInput): FlexForecastResult {
  parseLocalDate(input.today);
  const dates = eachDate(input.period.start, input.period.end);
  if (dates.length < 28 || dates.length > 31 || input.today < input.period.start)
    throw new RangeError("invalid_flex_forecast_period");
  quantity(input.legalFrameSeconds, 31 * 86400);
  quantity(input.contractSeconds, input.legalFrameSeconds);
  quantity(input.standardDaySeconds, 86400);
  if (input.standardDaySeconds === 0 || input.days.length !== dates.length)
    throw new RangeError("invalid_flex_forecast_days");
  const byDate = new Map(input.days.map((day) => [day.date, day]));
  if (byDate.size !== dates.length || dates.some((date) => !byDate.has(date)))
    throw new RangeError("invalid_flex_forecast_days");
  const standardOf = (day: FlexForecastDay) => day.standardDaySeconds ?? input.standardDaySeconds;
  for (const day of input.days) {
    quantity(standardOf(day), 86400);
    if (standardOf(day) === 0) throw new RangeError("invalid_flex_forecast_days");
    quantity(day.actualSeconds, 86400);
    quantity(day.paidLeaveSeconds, standardOf(day));
    if (
      (day.legalHoliday || day.absent || day.suspended || day.paidLeaveSeconds === standardOf(day)) &&
      day.actualSeconds > 0
    )
      throw new RangeError("flex_forecast_records_require_review");
    if (day.date > input.today && day.actualSeconds !== 0) throw new RangeError("flex_forecast_future_actual");
    if ((day.legalHoliday || day.scheduledHoliday || day.absent || day.suspended) && day.paidLeaveSeconds > 0)
      throw new RangeError("flex_forecast_leave_requires_review");
    if (day.actualSeconds + day.paidLeaveSeconds > 86400) throw new RangeError("invalid_flex_forecast_quantity");
  }
  const overrides = new Map<string, number>();
  for (const plan of input.plans ?? []) {
    quantity(plan.seconds, 86400);
    if (!byDate.has(plan.date) || plan.date < input.today || overrides.has(plan.date))
      throw new RangeError("invalid_flex_forecast_plan_date");
    overrides.set(plan.date, plan.seconds);
  }
  const completed = input.days.filter(
    (day) =>
      day.date < input.today &&
      !day.legalHoliday &&
      !day.scheduledHoliday &&
      !day.absent &&
      !day.suspended &&
      day.paidLeaveSeconds < standardOf(day),
  );
  // A half-day of annual leave is half a working day when deriving the pace.
  const workedDayUnits = completed.reduce(
    (sum, day) => sum + (standardOf(day) - day.paidLeaveSeconds) / input.standardDaySeconds,
    0,
  );
  const completedActual = completed.reduce((sum, day) => sum + day.actualSeconds, 0);
  const hasPace = workedDayUnits > 0 && completedActual > 0;
  const pace = hasPace ? Math.min(86400, Math.round(completedActual / workedDayUnits)) : input.standardDaySeconds;
  const days = dates.map((date) => {
    const day = byDate.get(date)!;
    const editable =
      date >= input.today &&
      !day.legalHoliday &&
      !day.absent &&
      !day.suspended &&
      day.paidLeaveSeconds < standardOf(day);
    const defaultSeconds =
      date < input.today || day.scheduledHoliday || !editable
        ? 0
        : Math.max(
            0,
            Math.min(86400, Math.round((pace * standardOf(day)) / input.standardDaySeconds)) -
              day.paidLeaveSeconds -
              (date === input.today ? day.actualSeconds : 0),
          );
    const plannedSeconds = overrides.get(date) ?? defaultSeconds;
    if ((!editable && plannedSeconds !== 0) || plannedSeconds + day.actualSeconds + day.paidLeaveSeconds > 86400)
      throw new RangeError("flex_forecast_plan_requires_review");
    return {
      date: day.date,
      standardDaySeconds: standardOf(day),
      suspended: day.suspended ?? false,
      actualSeconds: day.actualSeconds,
      paidLeaveSeconds: day.paidLeaveSeconds,
      legalHoliday: day.legalHoliday,
      scheduledHoliday: day.scheduledHoliday,
      absent: day.absent,
      plannedSeconds,
      editable,
    };
  });
  const actual = days.reduce((sum, d) => sum + d.actualSeconds, 0);
  const leave = days.reduce((sum, d) => sum + d.paidLeaveSeconds, 0);
  const futureLeave = days.filter((d) => d.date > input.today).reduce((sum, d) => sum + d.paidLeaveSeconds, 0);
  const projected = actual + days.reduce((sum, d) => sum + d.plannedSeconds, 0);
  const overtime = Math.max(0, projected - input.legalFrameSeconds);
  return {
    actualSeconds: actual,
    paidLeaveSeconds: leave - futureLeave,
    futurePaidLeaveSeconds: futureLeave,
    legalFrameSeconds: input.legalFrameSeconds,
    contractSeconds: input.contractSeconds,
    remainingContractSeconds: Math.max(0, input.contractSeconds - actual - leave),
    remainingLegalFrameSeconds: Math.max(0, input.legalFrameSeconds - actual),
    projectedActualSeconds: projected,
    projectedOvertimeSeconds: overtime,
    projectedShortageSeconds: Math.max(0, input.contractSeconds - projected - leave),
    projectedContractExcessSeconds: Math.max(0, projected + leave - overtime - input.contractSeconds),
    paceSeconds: pace,
    paceBasis: hasPace ? "actual_workdays" : "standard_day",
    remainingWorkdays: days.filter((d) => d.date >= input.today && !d.scheduledHoliday && d.editable).length,
    days,
  };
}
