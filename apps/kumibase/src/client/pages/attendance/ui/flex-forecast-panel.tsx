import { useEffect, useMemo, useState } from "react";

import type { Workspace } from "../../../entities/workspace/index.ts";
import * as ep from "../../../shared/api/index.ts";
import { useResource } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { duration, timestamp } from "../../../shared/lib/format/index.ts";
import { LoadState, Notice, Panel } from "../../../shared/ui/index.ts";
import { FlexCalendar } from "./flex-calendar.tsx";
import { FlexDayEditor } from "./flex-day-editor.tsx";
import { FlexPeriodConditionsPanel } from "./flex-period-conditions-panel.tsx";

export function FlexForecastPanel({
  workspace,
  employeeId,
  workplaceId,
  month,
  onConditionsSaved,
}: {
  workspace: Workspace;
  employeeId: string;
  workplaceId: string;
  month: string;
  onConditionsSaved?: () => void;
}) {
  useTranslation();
  const [plans, setPlans] = useState<ep.SimulateFlexForecastBody["plans"] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [lastForecast, setLastForecast] = useState<ep.FlexForecast | null>(null);
  const loader = useMemo(
    () => (signal: AbortSignal) =>
      plans === null
        ? workspace.request(ep.flexForecast, [employeeId, { workplaceId, month }, undefined], { signal })
        : workspace.request(ep.simulateFlexForecast, [employeeId, { plans }, { workplaceId, month }, undefined], {
            signal,
          }),
    [workspace.request, employeeId, workplaceId, month, plans],
  );
  const result = useResource(loader);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") result.reload();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [result.reload]);
  useEffect(() => {
    if (result.data) setLastForecast(result.data);
  }, [result.data]);
  const forecast = result.data ?? lastForecast;
  const selectedDay = forecast?.days.find((day) => day.date === selected);
  const apply = (date: string, seconds: number) => {
    if (!forecast) return;
    setPlans(
      forecast.days
        .filter((day) => day.editable)
        .map((day) => ({ date: day.date, seconds: day.date === date ? seconds : day.plannedSeconds })),
    );
    setSelected(null);
  };
  return (
    <>
      <FlexPeriodConditionsPanel
        workspace={workspace}
        employeeId={employeeId}
        workplaceId={workplaceId}
        month={month}
        onSaved={() => {
          setPlans(null);
          setLastForecast(null);
          result.reload();
          onConditionsSaved?.();
        }}
      />
      <Panel
        title={t("フレックスの時間外見込み")}
        description={t("清算期間末の見込みです。予測・予定は打刻や年休、給与の確定値には保存しません。")}
      >
        <LoadState {...result} />
        {result.error && forecast && <Notice>{t("再計算できなかったため、直前の見込みを表示しています。")}</Notice>}
        {forecast && (
          <>
            <p className="muted">{t("計算時点：{{value1}}", { value1: timestamp(forecast.asOf, "Asia/Tokyo") })}</p>
            {forecast.status === "provisional" && (
              <Notice>
                {t(
                  "未記録の所定日があります。記録済みの実績による暫定予測です。打刻・休暇・休業の記録を確認してください。",
                )}
              </Notice>
            )}
            {forecast.projectedOvertimeSeconds > 0 && (
              <Notice>{t("この予定では法定総枠を超える見込みです。勤務予定と36協定を確認してください。")}</Notice>
            )}
            <div className="stats-grid">
              <div className="stat">
                <p>{t("清算期間末の時間外見込み")}</p>
                <strong>{duration(forecast.projectedOvertimeSeconds)}</strong>
              </div>
              <div className="stat">
                <p>{t("法定総枠までの残り")}</p>
                <strong>{duration(forecast.remainingLegalFrameSeconds)}</strong>
              </div>
              <div className="stat">
                <p>{t("契約時間までの残り（年休予定込み）")}</p>
                <strong>{duration(forecast.remainingContractSeconds)}</strong>
              </div>
              <div className="stat">
                <p>{t("清算期間末の不足見込み")}</p>
                <strong>{duration(forecast.projectedShortageSeconds)}</strong>
              </div>
            </div>
            <FlexCalendar forecast={forecast} busy={result.loading} onSelect={setSelected} />
            {plans !== null && !result.loading && !result.error && (
              <p role="status">{t("勤務予定を反映して見込みを更新しました。")}</p>
            )}
            <details className="flex-calculation-details">
              <summary>{t("計算の内訳と前提")}</summary>
              <dl className="data-list">
                <div>
                  <dt>{t("実労働（法定休日を除く）")}</dt>
                  <dd>{duration(forecast.actualSeconds)}</dd>
                </div>
                <div>
                  <dt>{t("清算期間の契約時間")}</dt>
                  <dd>{duration(forecast.contractSeconds)}</dd>
                </div>
                <div>
                  <dt>{t("法定総枠")}</dt>
                  <dd>{duration(forecast.legalFrameSeconds)}</dd>
                </div>
                <div>
                  <dt>{t("清算期間末の実労働見込み")}</dt>
                  <dd>{duration(forecast.projectedActualSeconds)}</dd>
                </div>
                <div>
                  <dt>{t("取得済み・当日の年休換算時間")}</dt>
                  <dd>{duration(forecast.paidLeaveSeconds)}</dd>
                </div>
                <div>
                  <dt>{t("将来の承認済み年休換算時間")}</dt>
                  <dd>{duration(forecast.futurePaidLeaveSeconds)}</dd>
                </div>
                <div>
                  <dt>{t("休業による契約の充足時間")}</dt>
                  <dd>{duration(forecast.contractCreditSeconds + forecast.futureContractCreditSeconds)}</dd>
                </div>
                <div>
                  <dt>{t("法定内の契約超過見込み")}</dt>
                  <dd>{duration(forecast.projectedContractExcessSeconds)}</dd>
                </div>
              </dl>
              <p className="field-help">
                {t(
                  "個別条件がある日は、その日の標準時間に合わせて実績ペースを補正します。休職中は予測の対象から除きます。",
                )}
              </p>
              <p>
                {forecast.paceBasis === "actual_workdays"
                  ? t("予測の初期値は、完了した所定勤務日の実績ペース（1日 {{value1}}）です。", {
                      value1: duration(forecast.paceSeconds),
                    })
                  : t("完了した勤務日がないため、標準となる1日の時間（{{value1}}）を初期値にしています。", {
                      value1: duration(forecast.paceSeconds),
                    })}
              </p>
              <Notice>
                {t(
                  "当日の打刻中の勤務は計算時点まで含みます。今日の入力欄は、これから追加で働く予定時間です。法定休日労働と年休は法定時間外の見込みへ加算しません。残り時間は勤務を許可する上限ではありません。",
                )}
              </Notice>
            </details>
            {selectedDay && (
              <FlexDayEditor
                key={selectedDay.date}
                day={selectedDay}
                today={forecast.today}
                onApply={apply}
                close={() => setSelected(null)}
              />
            )}
          </>
        )}
        {forecast && (
          <button type="button" disabled={result.loading} onClick={result.reload}>
            {t("見込みを再計算")}
          </button>
        )}
        {plans !== null && (
          <button
            type="button"
            onClick={() => {
              setPlans(null);
              result.reload();
            }}
          >
            {t("実績ペースの予測へ戻す")}
          </button>
        )}
      </Panel>
    </>
  );
}
