import { useEffect, useRef, useState } from "react";

import { warningLabels } from "../../../entities/attendance/index.ts";
import type { Workspace } from "../../../entities/workspace/index.ts";
import * as endpoints from "../../../shared/api/index.ts";
import type { MonthlyReportParams } from "../../../shared/api/index.ts";
import type { MonthlyReport } from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { today, dateLabel, duration, monthLabel, shiftMonth, timestamp } from "../../../shared/lib/format/index.ts";
import { Link } from "../../../shared/lib/navigation/index.ts";
import { Empty, Field, LoadState, Notice, PageTitle } from "../../../shared/ui/index.ts";
import { CompliancePanel } from "../../../widgets/compliance-summary/index.ts";
import type { ForecastSelection } from "../model/forecast-overview.ts";
import { FlexForecastPanel } from "./flex-forecast-panel.tsx";
import { ForecastOverview } from "./forecast-overview.tsx";

export function AttendancePage({ workspace }: { workspace: Workspace }) {
  useTranslation();
  const [conditionsRevision, setConditionsRevision] = useState(0);
  const [selection, setSelection] = useState<ForecastSelection | null>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const overviewHeading = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selection) {
      detailHeading.current?.scrollIntoView({ block: "start" });
      detailHeading.current?.focus({ preventScroll: true });
    }
  }, [selection]);
  const [chosen, setChosen] = useState(workspace.membership.employeeId ?? workspace.employees[0]?.id ?? "");
  const id = workspace.employees.some((e) => e.id === chosen) ? chosen : (workspace.employees[0]?.id ?? "");
  return (
    <>
      <PageTitle
        title={workspace.canViewAll ? t("勤怠一覧") : t("自分の勤怠")}
        description={t("勤務時間と打刻の警告を、月度ごとに確認できます。")}
      />
      {!id ? (
        <Empty title={t("従業員が登録されていません")}>
          {workspace.canManage && (
            <Link className="button primary" href="/employees">
              {t("従業員を登録する")}
            </Link>
          )}
        </Empty>
      ) : (
        <>
          {workspace.canViewAll && (
            <>
              <div ref={overviewHeading} tabIndex={-1}>
                <ForecastOverview
                  conditionsRevision={conditionsRevision}
                  workspace={workspace}
                  onOpen={(next) => {
                    setChosen(next.employeeId);
                    setSelection(next);
                  }}
                />
              </div>
              <div className="forecast-detail-heading">
                <h2 ref={detailHeading} tabIndex={-1}>
                  {t("個人の勤怠")}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    overviewHeading.current?.scrollIntoView({ block: "start" });
                    overviewHeading.current?.focus({ preventScroll: true });
                  }}
                >
                  {t("見込み一覧に戻る")}
                </button>
              </div>
            </>
          )}
          <div className="filter-strip">
            <Field label={t("従業員")}>
              <select
                value={id}
                onChange={(e) => {
                  setChosen(e.currentTarget.value);
                  setSelection(null);
                }}
              >
                {workspace.employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.employeeCode}　{e.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Report
            onConditionsSaved={() => setConditionsRevision((revision) => revision + 1)}
            key={`${id}:${selection?.month ?? ""}:${selection?.workplaceId ?? ""}`}
            workspace={workspace}
            employeeId={id}
            initialFilters={selection?.employeeId === id ? selection : null}
          />
        </>
      )}
    </>
  );
}
function Report({
  workspace,
  employeeId,
  initialFilters,
  onConditionsSaved,
}: {
  workspace: Workspace;
  employeeId: string;
  initialFilters: ForecastSelection | null;
  onConditionsSaved: () => void;
}) {
  useTranslation();
  const context = useGet(workspace.request, endpoints.attendanceContext, [employeeId, undefined]),
    [filters, setFilters] = useState<{ workplaceId: string; month: string } | null>(initialFilters),
    [detail, setDetail] = useState<string | null>(null),
    w =
      context.data?.workplaces.find((x) => x.id === (filters?.workplaceId ?? context.data?.currentWorkplaceId)) ??
      context.data?.workplaces[0],
    month = filters?.month ?? w?.defaultMonth ?? "",
    reportArgs: [string, MonthlyReportParams, undefined] | null =
      w && month ? [employeeId, { workplaceId: w.id, month }, undefined] : null,
    report = useGet(workspace.request, endpoints.monthlyReport, reportArgs);
  const change = (workplaceId: string, next: string) => {
    setFilters({ workplaceId, month: next });
    setDetail(null);
  };
  return (
    <>
      <LoadState {...context} />
      {context.loaded && !context.data?.workplaces.length ? (
        <Empty title={t("雇用条件が設定されていません")}>
          <p>{t("事業場と勤怠の割り当てを、労務担当に確認してください。")}</p>
          {workspace.canManage && (
            <Link className="button" href="/employees">
              {t("従業員台帳を開く")}
            </Link>
          )}
        </Empty>
      ) : (
        w && (
          <>
            <div className="report-toolbar">
              <div className="month-picker">
                <button
                  aria-label={t("前の月度")}
                  disabled={!month || month === "1000-01"}
                  onClick={() => change(w.id, shiftMonth(month, -1))}
                >
                  ‹
                </button>
                <Field label={t("月度")}>
                  <input
                    type="month"
                    min="1000-01"
                    max="9999-12"
                    value={month}
                    onChange={(e) => change(w.id, e.currentTarget.value)}
                  />
                </Field>
                <button
                  aria-label={t("次の月度")}
                  disabled={!month || month === "9999-12"}
                  onClick={() => change(w.id, shiftMonth(month, 1))}
                >
                  ›
                </button>
              </div>
              <Field label={t("事業場")}>
                <select value={w.id} onChange={(e) => change(e.currentTarget.value, month || w.defaultMonth || "")}>
                  {context.data!.workplaces.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </Field>
              <button className="secondary" disabled={report.loading || !month} onClick={report.reload}>
                {t("最新の情報に更新")}
              </button>
            </div>
            <LoadState {...report} />
            {!month && <Notice>{t("月度を選択してください。")}</Notice>}

            {report.data?.workSystem === "flex" && (
              <FlexForecastPanel
                onConditionsSaved={() => {
                  report.reload();
                  onConditionsSaved();
                }}
                key={`flex:${employeeId}:${w.id}:${month}`}
                workspace={workspace}
                employeeId={employeeId}
                workplaceId={w.id}
                month={month}
              />
            )}
            {report.data && <Monthly result={report.data} onDay={setDetail} />}
            {report.data && (
              <CompliancePanel
                key={`${employeeId}:${w.id}:${month}`}
                workspace={workspace}
                employeeId={employeeId}
                workplaceId={w.id}
                month={month}
              />
            )}
            <p className="page-note">
              {t("時間は「時間:分:秒」で表示しています。勤怠の修正は労務担当に確認してください。")}
            </p>
            {detail && (
              <DayDialog
                key={`${employeeId}:${w.id}:${detail}`}
                workspace={workspace}
                employeeId={employeeId}
                workplaceId={w.id}
                date={detail}
                timeZone={w.timeZone}
                close={() => setDetail(null)}
              />
            )}
          </>
        )
      )}
    </>
  );
}
function Monthly({ result, onDay }: { result: MonthlyReport; onDay: (date: string) => void }) {
  useTranslation();
  const totals = result.totals;
  return (
    <>
      <div className="report-period">
        <div>
          <h2>{monthLabel(result.month)}</h2>
          <span>
            {result.period.start} 〜 {result.period.end}
          </span>
        </div>
        <span className={`tag ${result.isClosed ? "closed" : ""}`}>
          {result.isClosed ? t("締め済み") : t("未締め")}
        </span>
      </div>
      <div className="stats-grid">
        {[
          [t("実労働"), totals.workedSeconds],
          [t("時間外"), totals.overtimeSeconds],
          [t("深夜"), totals.lateNightSeconds],
          [t("法定休日労働"), totals.legalHolidaySeconds],
        ].map(([label, seconds]) => (
          <section className="stat" key={label}>
            <p>{label}</p>
            <strong>{duration(Number(seconds))}</strong>
          </section>
        ))}
      </div>
      <div className="totals-detail">
        <span>
          {t("所定内 ")}
          <b>{duration(totals.withinScheduledSeconds)}</b>
        </span>
        <span>
          {t("法定内残業 ")}
          <b>{duration(totals.extraWithinStatutorySeconds)}</b>
        </span>
        <span>
          {t("月60時間超 ")}
          <b>{duration(totals.overtimeOver60hSeconds)}</b>
        </span>
        <span>
          {t("有給 ")}
          <b>{duration(totals.paidLeaveSeconds)}</b>
        </span>
      </div>
      {(totals.deferredOvertimeSeconds ?? 0) > 0 && (
        <Notice>
          {t("過去月の労働に由来する清算時の時間外：{{value1}}。当月の実労働へ重ねて加算しません。", {
            value1: duration(totals.deferredOvertimeSeconds ?? 0),
          })}
        </Notice>
      )}
      {result.flex && (
        <Notice>
          <strong>{t("フレックス清算")}</strong>
          <p>
            {t("{{value1}} 法定総枠 {{value2}}{{value3}}", {
              value1: result.flex.settlementClosed
                ? t("清算期間の最終月です。")
                : t("清算期間の途中です。過不足は最終月に確定します。"),
              value2: duration(result.flex.legalFrameSeconds),
              value3:
                result.flex.settlementClosed && (result.isClosed || result.period.end < today())
                  ? t(" ／ 不足 {{value1}}", { value1: duration(result.flex.shortageSeconds) })
                  : "",
            })}
          </p>
          {!result.isClosed && result.period.end >= today() && <p>{t("清算期間末までは過不足は確定しません。")}</p>}
        </Notice>
      )}
      {result.warnings.length > 0 && (
        <details className="warning-list">
          <summary>{t("確認が必要な記録 {{value1}}件", { value1: result.warnings.length })}</summary>
          <ul>
            {result.warnings.map((w, i) => (
              <li key={`${w.code}:${w.date}:${i}`}>
                {w.date && (
                  <button className="text-button" onClick={() => onDay(w.date!)}>
                    {dateLabel(w.date)}
                  </button>
                )}{" "}
                {warningLabels()[w.code] ?? t("勤務の記録を確認してください。")}
              </li>
            ))}
          </ul>
        </details>
      )}
      <section className="panel report-table" aria-label={t("日ごとの勤怠")}>
        <p className="table-hint">{t("表は横にスクロールして確認できます。")}</p>
        <div className="table-scroll" tabIndex={0} role="region" aria-label={t("日ごとの勤怠表")}>
          <table>
            <thead>
              <tr>
                <th scope="col">{t("日付")}</th>
                <th scope="col">{t("実労働")}</th>
                <th scope="col">{t("所定内")}</th>
                <th scope="col">{t("時間外")}</th>
                <th scope="col">{t("深夜")}</th>
                <th scope="col">{t("休憩")}</th>
                <th scope="col">{t("確認")}</th>
              </tr>
            </thead>
            <tbody>
              {result.days.map((day) => {
                const warnings = result.warnings.filter((w) => w.date === day.date),
                  weekend = [0, 6].includes(new Date(`${day.date}T00:00:00Z`).getUTCDay());
                return (
                  <tr key={day.date} className={weekend ? "weekend" : ""}>
                    <th scope="row">
                      <button className="day-button" onClick={() => onDay(day.date)}>
                        {dateLabel(day.date)}
                      </button>
                    </th>
                    <td className="tabular">{duration(day.workedSeconds)}</td>
                    <td className="tabular muted">{duration(day.withinScheduledSeconds)}</td>
                    <td className={`tabular ${day.overtimeSeconds ? "emphasis" : ""}`}>
                      {duration(day.overtimeSeconds)}
                    </td>
                    <td className="tabular">{duration(day.lateNightSeconds)}</td>
                    <td className="tabular muted">{duration(day.recordedBreakSeconds + day.deductedBreakSeconds)}</td>
                    <td>
                      {warnings.length ? (
                        <button
                          className="warning-pill"
                          onClick={() => onDay(day.date)}
                          aria-label={t("{{value1}}の確認事項 {{value2}}件", {
                            value1: dateLabel(day.date),
                            value2: warnings.length,
                          })}
                        >
                          {t("{{value1}}件", { value1: warnings.length })}
                        </button>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
function DayDialog({
  workspace,
  employeeId,
  workplaceId,
  date,
  timeZone,
  close,
}: {
  workspace: Workspace;
  employeeId: string;
  workplaceId: string;
  date: string;
  timeZone: string;
  close: () => void;
}) {
  useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const resource = useGet(workspace.request, endpoints.dailyReport, [
    employeeId,
    { workplaceId: workplaceId, date: date },
    undefined,
  ]);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const d = resource.data?.day;
  return (
    <dialog ref={ref} className="day-dialog" aria-labelledby="day-title" onClose={close}>
      <header>
        <div>
          <p className="eyebrow">{t("勤務の詳細")}</p>
          <h2 id="day-title">{dateLabel(date)}</h2>
        </div>
        <button type="button" aria-label={t("勤務の詳細を閉じる")} onClick={() => ref.current?.close()}>
          ×
        </button>
      </header>
      <LoadState {...resource} />
      {d && (
        <>
          <dl className="data-list">
            <div>
              <dt>{t("実労働")}</dt>
              <dd>{duration(d.workedSeconds)}</dd>
            </div>
            <div>
              <dt>{t("時間外")}</dt>
              <dd>{duration(d.overtimeSeconds)}</dd>
            </div>
            <div>
              <dt>{t("打刻された休憩")}</dt>
              <dd>{duration(d.recordedBreakSeconds)}</dd>
            </div>
            <div>
              <dt>{t("自動控除した休憩")}</dt>
              <dd>{duration(d.deductedBreakSeconds)}</dd>
            </div>
            <div>
              <dt>{t("法定休日労働")}</dt>
              <dd>{duration(d.legalHolidaySeconds)}</dd>
            </div>
          </dl>
          <h3>{t("勤務区間")}</h3>
          {d.workIntervals.length ? (
            <ul className="intervals">
              {d.workIntervals.map((span, i) => (
                <li key={i}>
                  <span>{timestamp(span.start, timeZone)}</span>
                  <span aria-hidden="true">→</span>
                  <span>{timestamp(span.end, timeZone)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t("集計できる勤務区間はありません。")}</p>
          )}
          {resource.data!.warnings.map((warning, i) => (
            <Notice key={i}>{warningLabels()[warning.code] ?? t("勤務の記録を確認してください。")}</Notice>
          ))}
        </>
      )}
      <p className="muted">{t("秒単位の記録です。未退勤の勤務は時間を推測せず、集計から除いています。")}</p>
      <button className="secondary" onClick={() => ref.current?.close()}>
        {t("閉じる")}
      </button>
    </dialog>
  );
}
