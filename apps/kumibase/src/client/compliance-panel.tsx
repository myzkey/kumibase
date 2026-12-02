import * as ep from "../api/generated/client.ts";
import { t, useTranslation } from "./i18n.ts";
import type { Workspace } from "./types.ts";
import { LoadState, Notice, Panel, useGet } from "./ui.tsx";

const labels = (): Record<string, string> => ({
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
export function CompliancePanel({
  workspace,
  employeeId,
  workplaceId,
  month,
}: {
  workspace: Workspace;
  employeeId: string;
  workplaceId: string;
  month: string;
}) {
  useTranslation();
  const result = useGet(workspace.request, ep.attendanceCompliance, [employeeId, { workplaceId, month }, undefined]);
  return (
    <Panel
      title={t("36協定の実績と予兆")}
      description={t(
        "届出済みの協定と記録済みの労働時間から判定します。月途中の予測は将来の勤務の確定値ではありません。",
      )}
    >
      <LoadState {...result} />
      {result.data?.status === "incomplete" && (
        <Notice>
          {t(
            "未判定：協定の条件、発動手続、過去の勤務、前職・副業の確認資料、または集計期間の情報が不足しています。上限以内と判断できる状態ではありません。",
          )}
        </Notice>
      )}
      {result.data?.status === "checked" && result.data.findings.length === 0 && (
        <p>{t("現在記録されている数値に、上限への接近・超過は検出されていません。")}</p>
      )}
      {result.data?.findings.map((f, i) => (
        <Notice key={i} tone={f.severity === "violation" ? "error" : "info"}>
          {typeof f.detail.date === "string" ? f.detail.date : f.periodStart}：
          {labels()[f.code] ?? t("協定・勤務実績の確認が必要")}
        </Notice>
      ))}
    </Panel>
  );
}
