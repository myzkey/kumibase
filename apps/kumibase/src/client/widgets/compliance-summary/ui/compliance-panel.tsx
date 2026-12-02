import { complianceLabels } from "../../../entities/attendance/index.ts";
import type { Workspace } from "../../../entities/workspace/index.ts";
import * as ep from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { LoadState, Notice, Panel } from "../../../shared/ui/index.ts";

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
          {complianceLabels()[f.code] ?? t("協定・勤務実績の確認が必要")}
        </Notice>
      ))}
    </Panel>
  );
}
