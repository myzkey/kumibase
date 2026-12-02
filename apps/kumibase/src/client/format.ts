import { addDays, periodOf } from "@kumibase/datetime";

import type { WarningCode } from "../api/generated/models.ts";
import { currentLanguage, intlLocale, t } from "./i18n.ts";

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
export const roleLabels = (): Record<string, string> => ({
  admin: t("管理者"),
  hr: t("労務担当"),
  advisor: t("外部の専門家"),
  member: t("従業員"),
});
export const punchLabels = (): Record<string, string> => ({
  clock_in: t("出勤"),
  clock_out: t("退勤"),
  break_start: t("休憩開始"),
  break_end: t("休憩終了"),
});
export const warningLabels = (): Record<string, string> & Record<WarningCode, string> => ({
  missing_clock_out: t("退勤の打刻がありません。勤務時間には算入していません。"),
  duplicate_break_start: t("休憩開始が重複しています。"),
  continued_past_next_scheduled_start: t("勤務が翌日の始業時刻を超えています。"),
  clock_out_without_clock_in: t("対応する出勤のない退勤があります。"),
  break_without_clock_in: t("出勤のない休憩の打刻があります。"),
  break_end_without_start: t("対応する休憩開始がありません。"),
  break_not_ended: t("休憩終了の打刻がありません。"),
  insufficient_break: t("必要な休憩時間が不足しています。"),
  overlapping_absence: t("同じ日の休暇・休業記録が重なっています。取得内容を確認してください。"),
  overtime_premium_transition_requires_review: t(
    "月60時間超の割増の適用開始日をまたぐ月度です。累計方法の確認が必要なため自動締めできません。",
  ),
  schedule_classification_requires_review: t(
    "所定の時間帯と実勤務にずれがあり、所定内・所定外の時刻別分類を確認する必要があります。この自動締めの対象外です。",
  ),
  absence_leave_overlap: t("全日の休業と年休が重なっています。取得の記録を確認してください。"),
  period_boundary_requires_review: t("月度をまたぐ勤務の配賦には個別確認が必要です。この自動締めの対象外です。"),
  missing_work_record: t("所定労働日の勤務記録がありません。打刻漏れ・休暇・欠勤を確認してください。"),
  leave_work_overlap: t("全日年休と実労働が重なっています。取得内容を確認してください。"),
  absence_work_overlap: t("全日の休業と実労働が重なっています。休業記録を確認してください。"),
  auto_break_deducted: t("不足した休憩時間を自動控除しました。"),
  flex_frame_exceeds_legal: t("フレックスの所定時間が法定の総枠を超えています。"),
  variable_schedule_missing: t("変形制のシフトが設定されていません。"),
});

export const complianceLabels = (): Record<string, string> => ({
  approaching_monthly: t("月の上限に接近"),
  approaching_annual: t("年の上限に接近"),
  projected_monthly_over: t("現在のペースでは月上限を超える予測"),
  monthly_over_agreement: t("協定の月上限超過"),
  annual_over_agreement: t("協定の年上限超過"),
  months_over_general_exceeded: t("一般限度を超える月数の上限超過"),
  monthly_with_holiday_over_agreement: t("休日労働を含む協定月上限超過"),
  law_monthly_100h: t("休日労働を含む単月100時間以上"),
  law_multi_month_average_80h: t("複数月平均80時間の上限超過"),
  law_annual_720h: t("年間720時間の上限超過"),
  history_incomplete: t("判定に必要な履歴が不足"),
  agreement_general_exceeds_law: t("協定の一般上限に確認が必要"),
  agreement_special_exceeds_law: t("協定の特別条項に確認が必要"),
  agreement_conditions_missing: t("日別・休日・対象者の協定条件が未設定"),
  agreement_employee_not_covered: t("協定条件の対象外の従業員に時間外・休日労働"),
  daily_over_agreement: t("協定の1日の時間外上限超過"),
  daily_special_clause_required: t("日別の特別上限を使うための発動手続が未確認"),
  holiday_work_not_permitted: t("協定で認めていない法定休日労働"),
  holiday_days_over_agreement: t("協定の法定休日労働日数超過"),
  holiday_hours_over_agreement: t("協定の法定休日の1日労働上限超過"),
  holiday_time_outside_agreement: t("協定の許容時間帯外の法定休日労働"),
});
