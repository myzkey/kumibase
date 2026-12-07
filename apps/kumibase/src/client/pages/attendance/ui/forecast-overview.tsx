import { useMemo, useState } from "react";

import type { Workspace } from "../../../entities/workspace/index.ts";
import { ApiError, messageOf, useResource, type FlexForecastSummary } from "../../../shared/api/index.ts";
import { intlLocale, t, useTranslation } from "../../../shared/i18n/index.ts";
import { duration, timestamp, today } from "../../../shared/lib/format/index.ts";
import { choice } from "../../../shared/lib/forms/index.ts";
import { Field, LoadState, Notice, Panel } from "../../../shared/ui/index.ts";
import {
  loadForecastRows,
  sortForecastRows,
  type ForecastSelection,
  type ForecastSort,
} from "../model/forecast-overview.ts";

function statusLabel(summary: FlexForecastSummary) {
  switch (summary.status) {
    case "ready":
      return t("算出済み");
    case "provisional":
      return t("暫定（記録不足）");
    case "unsupported":
      return summary.workSystem === "fixed" ? t("対象外（固定時間制）") : t("対象外の勤務制度");
    case "unconfigured":
      return t("設定不足");
    case "review_required":
      return t("要確認");
    case "not_active":
      return t("対象期間に在籍なし");
    case "not_started":
      return t("清算期間の開始前");
    default:
      return t("要確認");
  }
}
const amount = (seconds: number | null | undefined) =>
  seconds == null ? <span aria-label={t("未計算")}>—</span> : duration(seconds);

export function ForecastOverview({
  workspace,
  onOpen,
  conditionsRevision = 0,
}: {
  workspace: Workspace;
  conditionsRevision?: number;
  onOpen: (selection: ForecastSelection) => void;
}) {
  useTranslation();
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [sort, setSort] = useState<ForecastSort>("overtime_desc");
  const [progress, setProgress] = useState({ key: "", completed: 0 });
  const rosterKey = JSON.stringify(
    workspace.employees.map((employee) => [employee.id, employee.employeeCode, employee.name]),
  );
  const key = `${workspace.membership.tenantId}:${month}:${rosterKey}:${conditionsRevision}`;
  const loader = useMemo(
    () =>
      !month
        ? null
        : async (signal: AbortSignal) => {
            setProgress({ key, completed: 0 });
            return loadForecastRows(workspace.request, workspace.employees, month, signal, (completed) =>
              setProgress({ key, completed }),
            );
          },
    [workspace.request, key],
  );
  const result = useResource(loader);
  const rows = sortForecastRows(
    result.data ?? workspace.employees.map((employee) => ({ employee, summary: null, error: null })),
    result.loading ? "employee_code" : sort,
    intlLocale(),
  );
  return (
    <Panel
      title={t("全従業員の見込み一覧")}
      description={t(
        "見込みは実績ペースの初期予測です。個人画面の試算は反映しません。対象外や計算できない人は未計算として表示します。",
      )}
    >
      <div className="forecast-overview-toolbar">
        <Field label={t("見込み一覧の月度")}>
          <input
            type="month"
            min="1000-01"
            max="9999-12"
            required
            value={month}
            onChange={(event) => setMonth(event.currentTarget.value)}
          />
        </Field>
        <Field label={t("見込み一覧の並べ替え")}>
          <select
            value={sort}
            disabled={result.loading}
            onChange={(event) =>
              setSort(
                choice(
                  event.currentTarget.value,
                  "overtime_desc",
                  "overtime_asc",
                  "shortage_desc",
                  "shortage_asc",
                  "employee_code",
                  "employee_name",
                ),
              )
            }
          >
            <option value="overtime_desc">{t("時間外見込みが多い順")}</option>
            <option value="overtime_asc">{t("時間外見込みが少ない順")}</option>
            <option value="shortage_desc">{t("不足見込みが多い順")}</option>
            <option value="shortage_asc">{t("不足見込みが少ない順")}</option>
            <option value="employee_code">{t("社員番号順")}</option>
            <option value="employee_name">{t("氏名順")}</option>
          </select>
        </Field>
        <button
          type="button"
          disabled={result.loading || !month}
          onClick={() => {
            workspace.reloadEmployees();
            result.reload();
          }}
        >
          {t("一覧を更新")}
        </button>
      </div>
      <LoadState {...result} />
      {result.loading && (
        <p role="status">
          {t("見込みを取得中：{{completed}} / {{total}}人", {
            completed: progress.key === key ? progress.completed : 0,
            total: workspace.employees.length,
          })}
        </p>
      )}
      {!month && <Notice>{t("月度を選択してください。")}</Notice>}
      {month && !result.error && (
        <>
          <p className="table-hint">
            {t("表は横にスクロールできます。各行の取得時点と記録の状態を確認してください。")}
          </p>
          <div
            className="table-scroll forecast-overview-scroll"
            tabIndex={0}
            role="region"
            aria-label={t("全従業員の見込み表")}
          >
            <table className="forecast-overview-table">
              <caption className="sr-only">{t("全従業員の見込み表")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("従業員")}</th>
                  <th scope="col">{t("事業場")}</th>
                  <th scope="col">{t("実労働（法定休日を除く）")}</th>
                  <th scope="col">{t("時間外見込み")}</th>
                  <th scope="col">{t("不足見込み")}</th>
                  <th scope="col">{t("状態")}</th>
                  <th scope="col">{t("個人の勤怠")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ employee, summary, error }) => (
                  <tr key={employee.id}>
                    <th scope="row">
                      <span>{employee.employeeCode}</span>
                      <strong>{employee.name}</strong>
                    </th>
                    <td>{summary?.workplaceName ?? "—"}</td>
                    <td>{amount(summary?.actualSeconds)}</td>
                    <td className={summary?.projectedOvertimeSeconds ? "forecast-attention" : undefined}>
                      {amount(summary?.projectedOvertimeSeconds)}
                    </td>
                    <td className={summary?.projectedShortageSeconds ? "forecast-attention" : undefined}>
                      {amount(summary?.projectedShortageSeconds)}
                    </td>
                    <td className="forecast-row-status">
                      <strong>{summary ? statusLabel(summary) : error ? t("取得に失敗") : t("読み込み中…")}</strong>
                      {summary?.reasonCode && summary.status !== "unsupported" && (
                        <small>{messageOf(new ApiError(400, summary.reasonCode))}</small>
                      )}
                      {error != null && <small>{messageOf(error)}</small>}
                      {summary && (
                        <small>
                          {t("取得時点")} {timestamp(summary.asOf, "Asia/Tokyo")}
                        </small>
                      )}
                    </td>
                    <td>
                      {!result.loading &&
                      summary?.workplaceId &&
                      (summary.status === "ready" || summary.status === "provisional") ? (
                        <>
                          {(
                            summary.workplaces ?? [
                              { workplaceId: summary.workplaceId, workplaceName: summary.workplaceName ?? "" },
                            ]
                          ).map((workplace) => (
                            <button
                              key={workplace.workplaceId}
                              type="button"
                              onClick={() =>
                                onOpen({ employeeId: employee.id, workplaceId: workplace.workplaceId, month })
                              }
                            >
                              {summary.workplaces ? workplace.workplaceName + " " : ""}
                              {t("カレンダーを開く")}
                            </button>
                          ))}
                        </>
                      ) : (
                        <span aria-label={t("未計算")}>—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  );
}
