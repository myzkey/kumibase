import { eachDate, parseLocalDate, type Period } from "@kumibase/datetime";

export type FlexForecastDay = {
  date: string;
  standardDaySeconds?: number;
  suspended?: boolean;
  absenceSeconds?: number;
  contractCreditSeconds?: number;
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
  /** Original payroll months; monthly 50-hour excess remains payable even if later work is low. */
  monthlyFrames?: readonly { start: string; end: string; averageFrameSeconds: number }[];
};
export type FlexForecastResult = {
  actualSeconds: number;
  paidLeaveSeconds: number;
  futurePaidLeaveSeconds: number;
  contractCreditSeconds: number;
  futureContractCreditSeconds: number;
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
    absenceSeconds: number;
    contractCreditSeconds: number;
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
  if (dates.length < 28 || dates.length > 93 || input.today < input.period.start)
    throw new RangeError("invalid_flex_forecast_period");
  quantity(input.legalFrameSeconds, 93 * 86400);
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
    quantity(day.absenceSeconds ?? 0, standardOf(day));
    quantity(day.contractCreditSeconds ?? 0, standardOf(day));
    if (day.paidLeaveSeconds + (day.absenceSeconds ?? 0) > standardOf(day))
      throw new RangeError("flex_forecast_leave_requires_review");
    if (
      (day.legalHoliday || day.absent || day.suspended || day.paidLeaveSeconds === standardOf(day)) &&
      day.actualSeconds > 0
    )
      throw new RangeError("flex_forecast_records_require_review");
    if (day.date > input.today && day.actualSeconds !== 0) throw new RangeError("flex_forecast_future_actual");
    if ((day.legalHoliday || day.scheduledHoliday || day.absent || day.suspended) && day.paidLeaveSeconds > 0)
      throw new RangeError("flex_forecast_leave_requires_review");
    if ((day.contractCreditSeconds ?? 0) > (day.absenceSeconds ?? 0))
      throw new RangeError("flex_forecast_leave_requires_review");
    if (day.actualSeconds + day.paidLeaveSeconds + (day.contractCreditSeconds ?? 0) > 86400)
      throw new RangeError("invalid_flex_forecast_quantity");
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
      day.paidLeaveSeconds + (day.absenceSeconds ?? 0) < standardOf(day),
  );
  // A half-day of annual leave is half a working day when deriving the pace.
  const workedDayUnits = completed.reduce(
    (sum, day) => sum + (standardOf(day) - day.paidLeaveSeconds - (day.absenceSeconds ?? 0)) / input.standardDaySeconds,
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
      day.paidLeaveSeconds + (day.absenceSeconds ?? 0) < standardOf(day);
    const defaultSeconds =
      date < input.today || day.scheduledHoliday || !editable
        ? 0
        : Math.max(
            0,
            Math.min(86400, Math.round((pace * standardOf(day)) / input.standardDaySeconds)) -
              day.paidLeaveSeconds -
              (day.absenceSeconds ?? 0) -
              (date === input.today ? day.actualSeconds : 0),
          );
    const plannedSeconds = overrides.get(date) ?? defaultSeconds;
    if (
      (!editable && plannedSeconds !== 0) ||
      plannedSeconds + day.actualSeconds + day.paidLeaveSeconds + (day.contractCreditSeconds ?? 0) > 86400
    )
      throw new RangeError("flex_forecast_plan_requires_review");
    return {
      date: day.date,
      standardDaySeconds: standardOf(day),
      suspended: day.suspended ?? false,
      absenceSeconds: day.absenceSeconds ?? 0,
      contractCreditSeconds: day.contractCreditSeconds ?? 0,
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
  const credit = days.reduce((sum, day) => sum + day.contractCreditSeconds, 0);
  const futureCredit = days.filter((d) => d.date > input.today).reduce((sum, d) => sum + d.contractCreditSeconds, 0);
  const futureLeave = days.filter((d) => d.date > input.today).reduce((sum, d) => sum + d.paidLeaveSeconds, 0);
  const projected = actual + days.reduce((sum, d) => sum + d.plannedSeconds, 0);
  let monthlyExcess = 0;
  if (input.monthlyFrames) {
    const frames = input.monthlyFrames;
    if (
      frames.length < 2 ||
      frames.length > 3 ||
      frames[0]?.start !== input.period.start ||
      frames.at(-1)?.end !== input.period.end
    )
      throw new RangeError("invalid_flex_forecast_period");
    for (let index = 0; index < frames.length; index++) {
      const frame = frames[index]!;
      parseLocalDate(frame.start);
      parseLocalDate(frame.end);
      quantity(frame.averageFrameSeconds, 31 * 86400);
      if (frame.start > frame.end || (index > 0 && eachDate(frames[index - 1]!.end, frame.start).length !== 2))
        throw new RangeError("invalid_flex_forecast_period");
      monthlyExcess += Math.max(
        0,
        days
          .filter((day) => day.date >= frame.start && day.date <= frame.end)
          .reduce((sum, day) => sum + day.actualSeconds + day.plannedSeconds, 0) - frame.averageFrameSeconds,
      );
    }
  } else if (dates.length > 31) throw new RangeError("invalid_flex_forecast_period");
  const overtime = Math.max(monthlyExcess, projected - input.legalFrameSeconds, 0);
  return {
    actualSeconds: actual,
    paidLeaveSeconds: leave - futureLeave,
    futurePaidLeaveSeconds: futureLeave,
    contractCreditSeconds: credit - futureCredit,
    futureContractCreditSeconds: futureCredit,
    legalFrameSeconds: input.legalFrameSeconds,
    contractSeconds: input.contractSeconds,
    remainingContractSeconds: Math.max(0, input.contractSeconds - actual - leave - credit),
    remainingLegalFrameSeconds: Math.max(0, input.legalFrameSeconds - actual),
    projectedActualSeconds: projected,
    projectedOvertimeSeconds: overtime,
    projectedShortageSeconds: Math.max(0, input.contractSeconds - projected - leave - credit),
    projectedContractExcessSeconds: Math.max(0, projected + leave + credit - overtime - input.contractSeconds),
    paceSeconds: pace,
    paceBasis: hasPace ? "actual_workdays" : "standard_day",
    remainingWorkdays: days.filter((d) => d.date >= input.today && !d.scheduledHoliday && d.editable).length,
    days,
  };
}
