import { requireInteger, RuleViolation } from "./validation.ts";

const millisecondsPerDay = 86_400_000;
const minimumDate = "1000-01-01";
const maximumDate = "9999-12-31";

/** UTCはグレゴリオ暦の演算器としてのみ使う。業務日付に実行環境のタイムゾーンを混ぜない。 */
export class CalendarDate {
  private constructor(
    readonly iso: string,
    readonly ordinal: number,
  ) {
    Object.freeze(this);
  }

  static parse(input: string): CalendarDate {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(input) || input < minimumDate || input > maximumDate)
      throw new RuleViolation("invalid_date");
    const timestamp = Date.parse(`${input}T00:00:00.000Z`);
    if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== input)
      throw new RuleViolation("invalid_date");
    return new CalendarDate(input, timestamp / millisecondsPerDay);
  }

  static fromOrdinal(ordinal: number): CalendarDate {
    requireInteger(ordinal, "ordinal", -354285, 2932896);
    return CalendarDate.parse(new Date(ordinal * millisecondsPerDay).toISOString().slice(0, 10));
  }

  get year(): number {
    return Number(this.iso.slice(0, 4));
  }
  get month(): number {
    return Number(this.iso.slice(5, 7));
  }
  get day(): number {
    return Number(this.iso.slice(8, 10));
  }
  get weekday(): number {
    return new Date(this.ordinal * millisecondsPerDay).getUTCDay();
  }

  shiftDays(delta: number): CalendarDate {
    requireInteger(delta, "days", -Number.MAX_SAFE_INTEGER);
    return CalendarDate.fromOrdinal(this.ordinal + delta);
  }

  /** 民法143条の満了日の翌日。応当日がなければ対象月末の翌日に進む。 */
  anniversary(months: number): CalendarDate {
    requireInteger(months, "months", -Number.MAX_SAFE_INTEGER);
    const monthNumber = this.year * 12 + this.month - 1 + months;
    const year = Math.floor(monthNumber / 12);
    const month = monthNumber - year * 12;
    requireInteger(year, "year", 1000, 9999);
    const target = new Date(Date.UTC(year, month, this.day));
    if (target.getUTCMonth() !== month) target.setUTCDate(1);
    return CalendarDate.parse(target.toISOString().slice(0, 10));
  }

  midnight(offsetSeconds: number): number {
    requireInteger(offsetSeconds, "offset", -86400, 86400);
    return this.ordinal * 86400 - offsetSeconds;
  }

  through(end: CalendarDate): CalendarDate[] {
    if (end.ordinal < this.ordinal) throw new RuleViolation("reversed_date_period");
    return Array.from({ length: end.ordinal - this.ordinal + 1 }, (_, index) =>
      CalendarDate.fromOrdinal(this.ordinal + index),
    );
  }

  toJSON(): string {
    return this.iso;
  }
  toString(): string {
    return this.iso;
  }
}

export class DatePeriod {
  readonly days: number;
  constructor(
    readonly start: CalendarDate,
    readonly end: CalendarDate,
  ) {
    if (start.ordinal > end.ordinal) throw new RuleViolation("reversed_date_period");
    this.days = end.ordinal - start.ordinal + 1;
    Object.freeze(this);
  }

  static payrollMonth(year: number, month: number, closingDay: number): DatePeriod {
    requireInteger(year, "year", 1000, 9999);
    requireInteger(month, "month", 1, 12);
    requireInteger(closingDay, "closing_day", 0, 28);
    const iso = (instant: Date) => CalendarDate.parse(instant.toISOString().slice(0, 10));
    if (closingDay === 0)
      return new DatePeriod(iso(new Date(Date.UTC(year, month - 1, 1))), iso(new Date(Date.UTC(year, month, 0))));
    const end = iso(new Date(Date.UTC(year, month - 1, closingDay)));
    const previous = iso(new Date(Date.UTC(year, month - 2, closingDay)));
    return new DatePeriod(previous.shiftDays(1), end);
  }

  contains(date: CalendarDate): boolean {
    return this.start.ordinal <= date.ordinal && date.ordinal <= this.end.ordinal;
  }
}
