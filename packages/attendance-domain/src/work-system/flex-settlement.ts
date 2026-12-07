import { eachDate } from "@kumibase/datetime";
import { CalendarDate, ValidationError } from "@kumibase/platform-domain";

import { type ClosingDay, PayrollMonth } from "../shared/values.ts";
import type { FlexSettings } from "./work-system.ts";
export function shiftPayrollMonth(month: PayrollMonth, amount: number) {
  const index = month.year * 12 + month.month - 1 + amount;
  return PayrollMonth.from(Math.floor(index / 12), (((index % 12) + 12) % 12) + 1);
}
/** Company-agreed settlement anchor; active employment bounds never reset the agreement silently. */
export function flexSettlementWindow(
  flex: FlexSettings,
  month: PayrollMonth,
  closing: ClosingDay,
  fallbackStart: CalendarDate,
  hireDate: CalendarDate,
  retireDate: CalendarDate | null,
) {
  const anchor = CalendarDate.of(flex.operationReview?.settlementAnchorDate ?? fallbackStart.value);
  const base = PayrollMonth.containing(anchor, closing);
  if (!base.period(closing).start.equals(anchor) && flex.settlementMonths.value > 1)
    throw new ValidationError("flex_anchor_not_period_start");
  const distance = (month.year - base.year) * 12 + month.month - base.month;
  if (distance < 0) throw new ValidationError("flex_settlement_not_effective");
  const index = distance % flex.settlementMonths.value,
    startMonth = shiftPayrollMonth(month, -index),
    endMonth = shiftPayrollMonth(startMonth, flex.settlementMonths.value - 1);
  const period = { start: startMonth.period(closing).start, end: endMonth.period(closing).end };
  const activeStart = hireDate.isAfter(period.start) ? hireDate : period.start,
    activeEnd = retireDate && retireDate.isBefore(period.end) ? retireDate : period.end;
  const first = PayrollMonth.containing(activeStart, closing),
    last = PayrollMonth.containing(activeEnd, closing);
  const activeMonths = (last.year - first.year) * 12 + last.month - first.month + 1;
  const activeIndex = (month.year - first.year) * 12 + month.month - first.month;
  const monthly = month.period(closing),
    activeDays = activeEnd.isBefore(activeStart)
      ? 0
      : eachDate(monthly.start.value, monthly.end.value).filter((d) => d >= activeStart.value && d <= activeEnd.value)
          .length;
  const total = flex.contractSeconds?.seconds ?? 0;
  const contribution =
    Math.floor((total * (index + 1)) / flex.settlementMonths.value) -
    Math.floor((total * index) / flex.settlementMonths.value);
  const partial = !activeStart.equals(period.start) || !activeEnd.equals(period.end);
  const cycleDays = eachDate(period.start.value, period.end.value);
  const activeThrough = cycleDays.filter(
    (date) => date >= activeStart.value && date <= activeEnd.value && date <= monthly.end.value,
  ).length;
  const activeBefore = cycleDays.filter(
    (date) => date >= activeStart.value && date <= activeEnd.value && date < monthly.start.value,
  ).length;
  const contractContribution = partial
    ? Math.floor((total * activeThrough) / cycleDays.length) - Math.floor((total * activeBefore) / cycleDays.length)
    : contribution;
  return {
    period,
    activeStart,
    activeEnd,
    index,
    startMonth,
    endMonth,
    activeMonths,
    activeIndex,
    activeDays,
    contribution,
    contractContribution,
    partial,
  };
}
