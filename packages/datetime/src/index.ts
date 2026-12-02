/**
 * 日付・時刻の基本型と演算。
 *
 * - 瞬間(Instant)は UTC の UNIX エポック秒(整数)。打刻の生データを秒まで保持するため
 * - 長さ(Seconds)も秒。分への換算は表示・出力の段階でだけ行う
 * - 業務上の日付(LocalDate)は "YYYY-MM-DD" の文字列。タイムゾーンを持たない暦日
 *
 * 地域時刻は UTC からの固定オフセットで表す(夏時間は扱わない)。
 * Temporal などの外部ライブラリには依存しない。
 */

export type Instant = number;
export type Seconds = number;
export type LocalDate = string;
/** 0 = 日曜 … 6 = 土曜 */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const MINUTE = 60;
export const HOUR = 3600;
export const DAY = 86400;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export type DateParts = {
  year: number;
  month: number;
  day: number;
};

export function parseLocalDate(date: LocalDate): DateParts {
  const m = DATE_RE.exec(date);
  if (!m) throw new RangeError(`invalid LocalDate: ${date}`);
  const parts = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  if (!isValidParts(parts)) throw new RangeError(`invalid LocalDate: ${date}`);
  return parts;
}

export function isValidLocalDate(date: string): date is LocalDate {
  const m = DATE_RE.exec(date);
  if (!m) return false;
  return isValidParts({ year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) });
}

/** 扱う年の範囲。Date.UTC は 0〜99 年を 1900 年代として解釈するため、それを避ける */
const MIN_YEAR = 1000;
const MAX_YEAR = 9999;

function isValidParts({ year, month, day }: DateParts): boolean {
  return (
    Number.isInteger(year) &&
    Number.isInteger(month) &&
    Number.isInteger(day) &&
    year >= MIN_YEAR &&
    year <= MAX_YEAR &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month)
  );
}

export function formatLocalDate({ year, month, day }: DateParts): LocalDate {
  if (!isValidParts({ year, month, day })) throw new RangeError("date is outside the supported calendar range");
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (
    !Number.isInteger(year) ||
    year < MIN_YEAR ||
    year > MAX_YEAR ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12
  )
    throw new RangeError("invalid calendar year or month");
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
}

/** ECMAScriptのグレゴリオ暦（4/100/400年）から数える。ホストのDate/TZに依存しない。 */
function daysBeforeYear(year: number): number {
  const preceding = year - 1;
  const leapDays = Math.floor(preceding / 4) - Math.floor(preceding / 100) + Math.floor(preceding / 400);
  // 西暦1年〜1969年は1969*365+477日。1970-01-01を通算日0とする。
  return preceding * 365 + leapDays - 719162;
}

/** 1970-01-01からの通算日。各月は暦の実日数で加算する。 */
export function toEpochDay(date: LocalDate): number {
  const parts = parseLocalDate(date);
  let ordinal = daysBeforeYear(parts.year) + parts.day - 1;
  for (let month = 1; month < parts.month; month++) ordinal += daysInMonth(parts.year, month);
  return ordinal;
}

export function fromEpochDay(epochDay: number): LocalDate {
  if (!Number.isSafeInteger(epochDay)) throw new RangeError("epoch day must be a finite integer");
  if (epochDay < daysBeforeYear(MIN_YEAR) || epochDay >= daysBeforeYear(MAX_YEAR + 1))
    throw new RangeError("date is outside the supported calendar range");
  let lower = MIN_YEAR;
  let upper = MAX_YEAR + 1;
  while (upper - lower > 1) {
    const candidate = Math.floor((lower + upper) / 2);
    if (daysBeforeYear(candidate) <= epochDay) lower = candidate;
    else upper = candidate;
  }
  let remaining = epochDay - daysBeforeYear(lower);
  let month = 1;
  while (remaining >= daysInMonth(lower, month)) {
    remaining -= daysInMonth(lower, month);
    month++;
  }
  return formatLocalDate({ year: lower, month, day: remaining + 1 });
}

export function addDays(date: LocalDate, days: number): LocalDate {
  if (!Number.isSafeInteger(days)) throw new RangeError("day increment must be a finite integer");
  return fromEpochDay(toEpochDay(date) + days);
}

/** b − a の日数 */
export function diffDays(a: LocalDate, b: LocalDate): number {
  return toEpochDay(b) - toEpochDay(a);
}

const WEEKDAYS: readonly Weekday[] = [0, 1, 2, 3, 4, 5, 6];

export function weekday(date: LocalDate): Weekday {
  // 1970-01-01 は木曜(4)
  return WEEKDAYS[(((toEpochDay(date) + 4) % 7) + 7) % 7]!;
}

export function compareDates(a: LocalDate, b: LocalDate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function minDate(a: LocalDate, b: LocalDate): LocalDate {
  return a <= b ? a : b;
}

export function maxDate(a: LocalDate, b: LocalDate): LocalDate {
  return a >= b ? a : b;
}

/** start から end まで(両端を含む)の日付を順に返す */
export function eachDate(start: LocalDate, end: LocalDate): LocalDate[] {
  const out: LocalDate[] = [];
  for (let d = toEpochDay(start), e = toEpochDay(end); d <= e; d++) out.push(fromEpochDay(d));
  return out;
}

/** 瞬間が属する地域の暦日 */
export function localDateOf(instant: Instant, offset: Seconds): LocalDate {
  if (!Number.isSafeInteger(instant) || !Number.isSafeInteger(offset) || !Number.isSafeInteger(instant + offset))
    throw new RangeError("instant and offset must be finite integer seconds");
  return fromEpochDay(Math.floor((instant + offset) / DAY));
}

/** 地域の暦日の 0 時を表す瞬間 */
export function startOfLocalDay(date: LocalDate, offset: Seconds): Instant {
  if (!Number.isSafeInteger(offset)) throw new RangeError("offset must be finite integer seconds");
  return toEpochDay(date) * DAY - offset;
}

/** 暦日の 0 時からの経過秒を瞬間に変換する(86400 以上なら翌日以降を指す) */
export function atLocalTime(date: LocalDate, secondsFromMidnight: Seconds, offset: Seconds): Instant {
  if (!Number.isSafeInteger(secondsFromMidnight)) throw new RangeError("local time must be finite integer seconds");
  return startOfLocalDay(date, offset) + secondsFromMidnight;
}

/**
 * 月単位の期間の満了に対応する日(応当日)を返す。
 * 応当日が無い場合(8/31 の6か月後など)は民法143条2項により月末で満了するため、
 * 翌日すなわち翌月1日を返す。年次有給休暇の「雇入れの日から6か月経過」の判定に使う。
 */
export function anniversaryAfterMonths(date: LocalDate, months: number): LocalDate {
  if (!Number.isSafeInteger(months)) throw new RangeError("month increment must be a finite integer");
  const { year, month, day } = parseLocalDate(date);
  const total = year * 12 + (month - 1) + months;
  const y = Math.floor(total / 12);
  const m = (((total % 12) + 12) % 12) + 1;
  if (day <= daysInMonth(y, m)) return formatLocalDate({ year: y, month: m, day });
  return m === 12
    ? formatLocalDate({ year: y + 1, month: 1, day: 1 })
    : formatLocalDate({ year: y, month: m + 1, day: 1 });
}

export function anniversaryAfterYears(date: LocalDate, years: number): LocalDate {
  return anniversaryAfterMonths(date, years * 12);
}

/** 半開区間 [start, end) */
export type Interval = {
  start: Instant;
  end: Instant;
};

function validateInterval(i: Interval): void {
  if (!Number.isSafeInteger(i.start) || !Number.isSafeInteger(i.end) || !Number.isSafeInteger(i.end - i.start))
    throw new RangeError("interval endpoints must be finite integer seconds");
}

export function intervalLength(i: Interval): Seconds {
  validateInterval(i);
  return Math.max(0, i.end - i.start);
}

export function overlap(a: Interval, b: Interval): Seconds {
  validateInterval(a);
  validateInterval(b);
  return Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
}

export function totalLength(intervals: readonly Interval[]): Seconds {
  return intervals.reduce((s, i) => s + intervalLength(i), 0);
}

/** a から b の区間群を取り除く。b は重なっていてもよい */
export function subtractIntervals(a: readonly Interval[], b: readonly Interval[]): Interval[] {
  for (const interval of a) validateInterval(interval);
  for (const interval of b) validateInterval(interval);
  // 切除区間を先に正規化する。入力区間a同士の重複は呼出側の意味を変えず保持する。
  const exclusions: Interval[] = [];
  for (const cut of b.filter((entry) => entry.start < entry.end).toSorted((x, y) => x.start - y.start)) {
    const tail = exclusions.at(-1);
    if (tail && cut.start <= tail.end) tail.end = Math.max(tail.end, cut.end);
    else exclusions.push({ ...cut });
  }
  const remainder: Interval[] = [];
  for (const source of a) {
    let cursor = source.start;
    for (const cut of exclusions) {
      if (cut.end <= cursor) continue;
      if (cut.start >= source.end) break;
      if (cursor < cut.start) remainder.push({ start: cursor, end: cut.start });
      cursor = Math.max(cursor, cut.end);
      if (cursor >= source.end) break;
    }
    if (cursor < source.end) remainder.push({ start: cursor, end: source.end });
  }
  return remainder.toSorted((x, y) => x.start - y.start);
}

/** 区間群と、指定した区間の重なりの合計 */
export function overlapWithAll(intervals: readonly Interval[], window: Interval): Seconds {
  return intervals.reduce((s, i) => s + overlap(i, window), 0);
}

/**
 * 月度(締め期間)。締め日の翌日起算で1か月を表す。
 * closingDay = 0 は月末締め(1日〜月末)、1〜28 はその日締め(前月 closingDay+1 日〜当月 closingDay 日)。
 * 月度の名前は終わりの日が属する年月で呼ぶ(例: 15日締めの 2026-04 は 3/16〜4/15)。
 */
export type Period = {
  start: LocalDate;
  end: LocalDate;
};

export function periodOf(year: number, month: number, closingDay: number): Period {
  daysInMonth(year, month);
  if (!Number.isInteger(closingDay) || closingDay < 0 || closingDay > 28) {
    throw new RangeError(`closingDay must be 0 (month end) or 1..28: ${closingDay}`);
  }
  if (closingDay === 0) {
    return {
      start: formatLocalDate({ year, month, day: 1 }),
      end: formatLocalDate({ year, month, day: daysInMonth(year, month) }),
    };
  }
  const end = formatLocalDate({ year, month, day: closingDay });
  const prev = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
  // 前月の締め日の翌日から(28日締めの3月度は、平年なら 3/1 から)
  return { start: addDays(formatLocalDate({ ...prev, day: closingDay }), 1), end };
}

export function periodDays(period: Period): number {
  return diffDays(period.start, period.end) + 1;
}

export function formatDuration(seconds: Seconds): string {
  const sign = seconds < 0 ? "-" : "";
  const abs = Math.abs(seconds);
  const h = Math.floor(abs / HOUR);
  const m = Math.floor((abs % HOUR) / MINUTE);
  return `${sign}${h}:${String(m).padStart(2, "0")}`;
}

/** 秒を分に換算する。端数は労働者に有利な向き(切り上げ)に寄せる */
export function toMinutesCeil(seconds: Seconds): number {
  return Math.ceil(seconds / MINUTE);
}
