import { addDays, periodOf } from "@kumibase/datetime";

import { currentLanguage, intlLocale, t } from "../../i18n/index.ts";

export const timeAmountPattern = "(?:(?:[0-9]|[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?|24:00(?::00)?)";

export function duration(seconds: number): string {
  const sign = seconds < 0 ? "−" : "",
    n = Math.abs(seconds),
    h = Math.floor(n / 3600),
    m = Math.floor((n % 3600) / 60),
    s = n % 60;
  return `${sign}${h}:${String(m).padStart(2, "0")}:${s < 10 ? "0" : ""}${s}`;
}
export function weekdayLabels(width: "short" | "long" = "short"): string[] {
  const formatter = new Intl.DateTimeFormat(intlLocale(), { weekday: width, timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, day) => formatter.format(new Date(Date.UTC(2026, 0, 4 + day))));
}
export function dateLabel(date: string): string {
  const [, month, day] = date.split("-").map(Number);
  const value = new Date(`${date}T00:00:00Z`);
  if (currentLanguage() === "ja") return `${month}/${day}(${weekdayLabels()[value.getUTCDay()]})`;
  return new Intl.DateTimeFormat(intlLocale(), {
    month: "short",
    day: "numeric",
    weekday: "short",
    timeZone: "UTC",
  }).format(value);
}
export const monthLabel = (month: string) =>
  t("{{year}}年{{month}}月度", { year: Number(month.slice(0, 4)), month: Number(month.slice(5, 7)) });
export const timestamp = (instant: number, timeZone: string) =>
  new Intl.DateTimeFormat(intlLocale(), {
    timeZone,
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(instant * 1000);
export const today = (timeZone = "Asia/Tokyo") => {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  return `${p.find((x) => x.type === "year")!.value}-${p.find((x) => x.type === "month")!.value}-${p.find((x) => x.type === "day")!.value}`;
};
export function shiftMonth(month: string, delta: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}
export function nextPeriod(date: string, closingDay: number): string {
  let month = date.slice(0, 7);
  if (closingDay !== 0 && Number(date.slice(8)) > closingDay) month = shiftMonth(month, 1);
  const p = periodOf(Number(month.slice(0, 4)), Number(month.slice(5)), closingDay);
  return addDays(p.end, 1);
}
export const tomorrow = (date: string) => addDays(date, 1);
export function timeSeconds(value: string): number {
  const parts = value.split(":").map(Number);
  return (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0);
}
export function secondsTime(seconds: number): string {
  return `${String(Math.floor(seconds / 3600) % 24).padStart(2, "0")}:${String(Math.floor((seconds % 3600) / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
