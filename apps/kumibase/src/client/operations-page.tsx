import { useState } from "react";

import * as ep from "../api/generated/client.ts";
import type { AttendanceRequest } from "../api/generated/models.ts";
import { AgreementSettingsPanel } from "./agreement-settings-panel.tsx";
import { t, useTranslation, intlLocale } from "./i18n.ts";
import { PayrollHandoffPanel } from "./payroll-handoff-panel.tsx";
import { requestReplayKey, clearRequestReplayKey } from "./request-replay.ts";
import type { Workspace } from "./types.ts";
import {
  choice,
  Field,
  FormStatus,
  LoadState,
  Link,
  Notice,
  PageTitle,
  Panel,
  Submit,
  useForm,
  useGet,
  value,
} from "./ui.tsx";

const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
function download(file: { fileName: string; content: string }) {
  const url = URL.createObjectURL(new Blob([file.content], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = file.fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const kindLabel = (): Record<string, string> => ({
  clock_in: t("出勤"),
  clock_out: t("退勤"),
  break_start: t("休憩開始"),
  break_end: t("休憩終了"),
});
const stateLabel = (): Record<string, string> => ({
  pending: t("承認待ち"),
  approved: t("承認済み"),
  rejected: t("却下"),
  withdrawn: t("取下げ"),
});
const typeLabel = (): Record<string, string> => ({
  punch_correction: t("打刻修正"),
  leave: t("年次有給休暇"),
  break_waiver: t("旧休憩控除の取消し"),
});
export function OperationsPage({
  workspace,
  mode,
}: {
  workspace: Workspace;
  mode: "requests" | "leave" | "closing" | "members";
}) {
  useTranslation();
  const [employee, setEmployee] = useState(workspace.membership.employeeId ?? workspace.employees[0]?.id ?? "");
  return (
    <>
      <PageTitle
        title={
          mode === "requests"
            ? t("申請・承認")
            : mode === "leave"
              ? t("休暇管理")
              : mode === "members"
                ? t("利用者の権限")
                : t("締め・帳簿・給与出力")
        }
        description={t("修正前の記録と判断の履歴を残し、確認した内容を確定します。")}
      />
      {(mode === "requests" || mode === "leave") && (
        <Field label={t("対象の従業員")}>
          <select value={employee} onChange={(e) => setEmployee(e.currentTarget.value)}>
            {workspace.employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.employeeCode}　{e.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {mode === "requests" && employee && <Requests key={employee} workspace={workspace} employee={employee} />}
      {mode === "leave" && employee && <Leave key={employee} workspace={workspace} employee={employee} />}
      {mode === "closing" && workspace.canManage && <Closing workspace={workspace} />}
      {mode === "members" && workspace.membership.roles.includes("admin") && <Members workspace={workspace} />}
    </>
  );
}
function Requests({ workspace: w, employee }: { workspace: Workspace; employee: string }) {
  useTranslation();
  const [type, setType] = useState<"punch_correction" | "leave" | "break_waiver">("punch_correction");
  const [date, setDate] = useState(today),
    [target, setTarget] = useState("");
  const [history, setHistory] = useState(false);
  const request = useGet(w.request, ep.operationRequests, [
    w.canManage && !history ? {} : { employeeId: employee },
    undefined,
  ]);
  const capacity = useGet(w.request, ep.approvalCapacity, [employee, undefined]);
  const from = Date.parse(date + "T00:00:00+09:00") / 1000;
  const punches = useGet(
    w.request,
    ep.punches,
    Number.isFinite(from) ? [employee, { from: String(from), to: String(from + 2 * 86400 - 1) }, undefined] : null,
  );
  const form = useForm(
    async (d) => {
      const unit = choice(value(d, "unit") || "day", "day", "half", "hours");
      const kind = choice(value(d, "kind") || "clock_out", "clock_in", "clock_out", "break_start", "break_end");
      const cancelled = value(d, "action") === "cancel";
      const payload = {
        employeeId: employee,
        date,
        type,
        reason: value(d, "reason"),
        steps: Number(value(d, "steps") || 1),
        ...(type === "punch_correction"
          ? {
              corrections: [
                { target: target || null, kind, at: cancelled ? null : Date.parse(value(d, "at") + "+09:00") / 1000 },
              ],
            }
          : {}),
        ...(type === "leave" ? { unit, hours: unit === "hours" ? Number(value(d, "hours")) : null } : {}),
      };
      const scope = `request:${w.membership.tenantId}:${w.me.user.userId}:${employee}`;
      await w.request(ep.submitAttendanceRequest, [
        { ...payload, idempotencyKey: await requestReplayKey(scope, payload) },
        undefined,
      ]);
      clearRequestReplayKey(scope);
      request.reload();
      punches.reload();
    },
    { message: t("申請しました。承認されると記録に反映されます。") },
  );
  return (
    <>
      <Panel
        title={t("申請する")}
        description={t("打刻漏れの追加・時刻訂正・取消しも、元の記録を残して承認を受けます。日時は日本時間です。")}
      >
        <form aria-label={t("勤怠申請")} onSubmit={form.onSubmit}>
          <div className="form-grid">
            <Field label={t("申請の種類")}>
              <select
                value={type}
                onChange={(e) => setType(choice(e.currentTarget.value, "punch_correction", "leave", "break_waiver"))}
              >
                <option value="punch_correction">{t("打刻修正")}</option>
                <option value="leave">{t("年次有給休暇")}</option>
                <option value="break_waiver">{t("旧休憩控除の取消し")}</option>
              </select>
            </Field>
            <Field label={t("勤務日")}>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => {
                  setDate(e.currentTarget.value);
                  setTarget("");
                }}
              />
            </Field>
          </div>
          {type === "punch_correction" && (
            <>
              <LoadState {...punches} />
              <Field label={t("修正する打刻")}>
                <select value={target} onChange={(e) => setTarget(e.currentTarget.value)}>
                  <option value="">{t("打刻漏れを追加")}</option>
                  {punches.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {new Date(p.occurredAt * 1000).toLocaleString(intlLocale(), { timeZone: "Asia/Tokyo" })}　
                      {p.kind === "clock_in"
                        ? t("出勤")
                        : p.kind === "clock_out"
                          ? t("退勤")
                          : p.kind === "break_start"
                            ? t("休憩開始")
                            : t("休憩終了")}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="form-grid">
                <Field label={t("操作")}>
                  <select name="action">
                    <option value="replace">{t("追加・時刻の訂正")}</option>
                    {target && <option value="cancel">{t("この打刻を取消し")}</option>}
                  </select>
                </Field>
                <Field label={t("打刻の種類")}>
                  <select name="kind" defaultValue="clock_out">
                    <option value="clock_in">{t("出勤")}</option>
                    <option value="clock_out">{t("退勤")}</option>
                    <option value="break_start">{t("休憩開始")}</option>
                    <option value="break_end">{t("休憩終了")}</option>
                  </select>
                </Field>
                <Field label={t("正しい日時")}>
                  <input name="at" type="datetime-local" step="1" defaultValue={date + "T18:00:00"} />
                </Field>
              </div>
            </>
          )}
          {type === "leave" && (
            <div className="form-grid">
              <Field label={t("取得単位")}>
                <select name="unit">
                  <option value="day">{t("1日")}</option>
                  <option value="half">{t("半日")}</option>
                  <option value="hours">{t("時間単位")}</option>
                </select>
              </Field>
              <Field label={t("時間単位の場合の時間数")}>
                <input name="hours" type="number" min="1" max="24" defaultValue="1" />
              </Field>
            </div>
          )}
          <Field label={t("理由")}>
            <textarea name="reason" required maxLength={1000} />
          </Field>
          <Field label={t("必要な承認数")} help={t("各段階は申請者以外の異なる担当者が承認します。")}>
            <input name="steps" type="number" min="1" max="5" defaultValue="1" required />
          </Field>
          <LoadState {...capacity} />
          {capacity.data && (
            <Notice>
              {t(
                "申請者と対象本人を除く承認可能な担当者：{{value1}}人。必要な段数に足りない場合は管理者に担当者の追加を依頼してください。",
                { value1: capacity.data.available },
              )}
            </Notice>
          )}
          <Submit busy={form.busy} disabled={capacity.data?.available === 0}>
            {t("申請する")}
          </Submit>
          <FormStatus form={form} />
        </form>
      </Panel>
      <Panel title={w.canManage ? t("承認待ちの申請") : t("申請履歴")}>
        {w.canManage && (
          <Field label={t("申請の表示範囲")}>
            <select
              value={history ? "history" : "pending"}
              onChange={(e) => setHistory(e.currentTarget.value === "history")}
            >
              <option value="pending">{t("会社全体の承認待ち")}</option>
              <option value="history">{t("選択した従業員の全履歴")}</option>
            </select>
          </Field>
        )}
        <LoadState {...request} />
        {request.data?.length === 0 && <p>{t("該当する申請はありません。")}</p>}
        {request.data?.map((r) => (
          <RequestDecision
            key={`${r.id}:${r.version}`}
            workspace={w}
            item={r}
            refresh={() => {
              request.reload();
              punches.reload();
            }}
          />
        ))}
      </Panel>
    </>
  );
}
function RequestDecision({
  workspace: w,
  item: r,
  refresh,
}: {
  workspace: Workspace;
  item: AttendanceRequest;
  refresh: () => void;
}) {
  useTranslation();
  const own = r.requestedBy === w.me.user.userId;
  const subjectSelf = r.employeeId === w.membership.employeeId;
  const comparison = useGet(
    w.request,
    ep.attendanceRequestComparison,
    r.type === "punch_correction" ? [r.id, undefined] : null,
  );
  const form = useForm(
    async (d) => {
      await w.request(ep.decideAttendanceRequest, [
        r.id,
        {
          expectedVersion: r.version,
          decision: choice(value(d, "decision"), "approve", "reject", "withdraw"),
          comment: value(d, "comment") || null,
        },
        undefined,
      ]);
      refresh();
    },
    { message: t("判断を記録しました。") },
  );
  const person = w.employees.find((e) => e.id === r.employeeId);
  return (
    <article
      className="panel"
      aria-label={t("{{value1}}の{{value2}}", { value1: r.date, value2: typeLabel()[r.type] ?? r.type })}
    >
      <h3>
        {r.date}　{person?.name ?? t("従業員")}　{typeLabel()[r.type] ?? r.type}
      </h3>
      <p>
        {stateLabel()[r.status] ?? r.status}{" "}
        {r.currentStep ? t("（{{value1}}/{{value2}}段階）", { value1: r.currentStep, value2: r.steps }) : ""}
      </p>
      <p>{r.reason}</p>
      {r.corrections.map((c, i) => (
        <p key={i}>
          {c.at === null ? t("取消し") : new Date(c.at * 1000).toLocaleString(intlLocale(), { timeZone: "Asia/Tokyo" })}
          　{kindLabel()[c.kind] ?? t("打刻")}
        </p>
      ))}
      <LoadState {...comparison} />
      {comparison.data?.map((c, i) => (
        <p key={i}>
          {t("変更前：{{value1}} → 変更後：{{value2}}", {
            value1:
              c.beforeAt === null
                ? t("打刻なし")
                : `${new Date(c.beforeAt * 1000).toLocaleString(intlLocale(), { timeZone: "Asia/Tokyo" })} ${c.beforeKind ? kindLabel()[c.beforeKind] : ""}`,
            value2:
              c.afterAt === null
                ? t("取消し")
                : `${new Date(c.afterAt * 1000).toLocaleString(intlLocale(), { timeZone: "Asia/Tokyo" })} ${kindLabel()[c.afterKind] ?? t("打刻")}`,
          })}
        </p>
      ))}
      {r.decisions.length > 0 && (
        <details>
          <summary>{t("判断の履歴（{{value1}}件）", { value1: r.decisions.length })}</summary>
          {r.decisions.map((d, i) => (
            <p key={i}>
              {t("{{value1}}段階：{{value2}} ／ {{value3}} ／ {{value4}} ／ {{value5}}", {
                value1: d.step,
                value2: d.decision === "approve" ? t("承認") : d.decision === "reject" ? t("却下") : t("取下げ"),
                value3: new Date(d.at * 1000).toLocaleString(intlLocale(), { timeZone: "Asia/Tokyo" }),
                value4: d.by,
                value5: d.comment ?? t("コメントなし"),
              })}
            </p>
          ))}
        </details>
      )}
      {r.status === "pending" && subjectSelf && !own && (
        <Notice>{t("自分の勤怠の承認は別の担当者に依頼してください。")}</Notice>
      )}
      {r.leave && (
        <p>
          {t("取得：{{value1}}", {
            value1:
              r.leave.unit === "day"
                ? t("1日")
                : r.leave.unit === "half"
                  ? t("半日")
                  : t("{{value1}}時間", { value1: r.leave.hours ?? "—" }),
          })}
        </p>
      )}
      {r.status === "pending" && (own || (w.canManage && !subjectSelf)) && (
        <form onSubmit={form.onSubmit}>
          <Field label={t("判断")}>
            <select name="decision">
              {own ? (
                <option value="withdraw">{t("取下げ")}</option>
              ) : (
                <>
                  <option value="approve">{t("承認")}</option>
                  <option value="reject">{t("却下")}</option>
                </>
              )}
            </select>
          </Field>
          <Field label={t("コメント")}>
            <input name="comment" maxLength={1000} />
          </Field>
          <Submit busy={form.busy}>{t("判断を記録")}</Submit>
          <FormStatus form={form} />
        </form>
      )}
    </article>
  );
}
function Leave({ workspace: w, employee }: { workspace: Workspace; employee: string }) {
  useTranslation();
  const [date, setDate] = useState(today);
  const leave = useGet(w.request, ep.employeeLeave, [employee, { asOf: date }, undefined]);
  const setupPage = [
    "employment_not_effective",
    "employment_not_configured",
    "attendance_not_effective",
    "attendance_not_configured",
  ].includes(leave.errorCode ?? "")
    ? "/employees"
    : [
          "workplace_not_configured",
          "work_system_not_configured",
          "work_system_not_effective",
          "work_rule_not_configured",
          "work_rule_not_effective",
          "calendar_not_configured",
          "calendar_not_effective",
        ].includes(leave.errorCode ?? "")
      ? "/settings"
      : null;
  const form = useForm(
    async (d) => {
      await w.request(ep.grantEmployeeLeave, [
        employee,
        {
          date: value(d, "date"),
          days: Number(value(d, "days")),
          attended: Number(value(d, "attended")),
          workdays: Number(value(d, "workdays")),
          reason: value(d, "reason"),
        },
        undefined,
      ]);
      leave.reload();
    },
    { message: t("年休を付与しました。") },
  );
  const output = useForm(async (d) => {
    const format = value(d, "format");
    download(
      await w.request(format === "worker" ? ep.workerRegisterFile : ep.annualLeaveBookFile, [
        employee,
        { asOf: date },
        undefined,
      ]),
    );
  });
  return (
    <>
      <Field label={t("確認する日")}>
        <input type="date" value={date} required onChange={(e) => setDate(e.currentTarget.value)} />
      </Field>
      {setupPage ? (
        <Notice>
          <p>{leave.error}</p>
          {w.canManage ? (
            <Link href={setupPage}>
              {setupPage === "/employees"
                ? t("従業員台帳で雇用条件・勤怠の割り当てを確認")
                : t("設定で勤務制度・就業規則・休日を確認")}
            </Link>
          ) : (
            <p>{t("労務担当者に設定の確認を依頼してください。")}</p>
          )}
        </Notice>
      ) : (
        <LoadState {...leave} />
      )}
      {leave.data && (
        <Panel title={t("年次有給休暇")}>
          <p>
            {t("実績残高：")}
            <strong>
              {t("{{value1}}日 {{value2}}時間", { value1: leave.data.balance.days, value2: leave.data.balance.hours })}
            </strong>
          </p>
          <p>
            {t("予約を反映した{{value1}}時点：{{value2}}日 {{value3}}時間", {
              value1: leave.data.projectedAsOf,
              value2: leave.data.projectedBalance.days,
              value3: leave.data.projectedBalance.hours,
            })}
          </p>
          {leave.data.errors.length > 0 && (
            <Notice tone="error">
              {t("年休の充当に確認が必要です。担当者が取得と付与の履歴を確認してください。")}
            </Notice>
          )}
          {leave.data.obligations.map((o) => (
            <p key={o.grantId}>
              {t("{{value1}}までの取得義務：{{value2}}日、取得{{value3}}日、残り{{value4}}日", {
                value1: o.deadline,
                value2: o.required,
                value3: o.taken,
                value4: o.remaining,
              })}
            </p>
          ))}
          {leave.data.dueGrants.length > 0 && (
            <Notice>
              {t("未付与の予定があります：{{value1}}。出勤率等を確認して付与してください。", {
                value1: leave.data.dueGrants
                  .map((g) => t("{{value1}} {{value2}}日", { value1: g.date, value2: g.days }))
                  .join("、"),
              })}
            </Notice>
          )}
          <h3>{t("取得履歴")}</h3>
          {leave.data.usages.map((u) => (
            <p key={u.id}>
              {u.date}　
              {u.unit === "day"
                ? t("1日")
                : u.unit === "half"
                  ? t("半日")
                  : t("{{value1}}時間", { value1: u.hours ?? "—" })}
              {u.cancelledAt ? t("（取消し）") : ""}
            </p>
          ))}
        </Panel>
      )}
      {w.canManage && (
        <Panel
          title={t("年休を付与")}
          description={t("全労働日・出勤扱いとなる日を確認してください。法定日数を下回る付与は受け付けません。")}
        >
          <form aria-label={t("年休付与")} onSubmit={form.onSubmit}>
            <div className="form-grid">
              <Field label={t("付与日")}>
                <input name="date" type="date" required defaultValue={date} />
              </Field>
              <Field label={t("付与日数")}>
                <input name="days" type="number" min="1" max="60" step="0.5" required defaultValue={10} />
              </Field>
              <Field label={t("全労働日数")}>
                <input name="workdays" type="number" min="1" required />
              </Field>
              <Field label={t("出勤扱いの日数")}>
                <input name="attended" type="number" min="0" required />
              </Field>
            </div>
            <Field label={t("確認した根拠・理由")}>
              <textarea name="reason" required maxLength={1000} />
            </Field>
            <Submit busy={form.busy} disabled={!leave.data || leave.loading || Boolean(leave.error)}>
              {t("確認して付与")}
            </Submit>
            <FormStatus form={form} />
          </form>
        </Panel>
      )}
      {w.canViewAll && (
        <Panel title={t("法定帳簿を出力")}>
          <form onSubmit={output.onSubmit}>
            <Field label={t("帳簿")}>
              <select name="format">
                <option value="leave">{t("年次有給休暇管理簿")}</option>
                {w.canManage && <option value="worker">{t("労働者名簿")}</option>}
              </select>
            </Field>
            <Submit busy={output.busy}>{t("CSVをダウンロード")}</Submit>
            <FormStatus form={output} />
          </form>
        </Panel>
      )}
      <AbsencesPanel workspace={w} employee={employee} />
      <Notice>
        {t("産休・育児介護等の休業は年休残高とは別の記録です。年休の申請で代用せず、労務担当者に届け出てください。")}
      </Notice>
    </>
  );
}
const absenceLabels = (): Record<string, string> => ({
  maternity: t("産前産後休業"),
  childcare: t("育児休業"),
  birth_childcare: t("出生時育児休業"),
  caregiving: t("介護休業"),
  child_nursing: t("子の看護等休暇"),
  care_leave: t("介護休暇"),
  menstrual: t("生理休暇"),
  special: t("会社の特別休暇"),
  occupational_injury: t("業務上傷病の休業"),
  company_shutdown: t("会社都合の休業"),
  personal_sickness: t("私傷病による欠勤"),
});
function AbsencesPanel({ workspace: w, employee }: { workspace: Workspace; employee: string }) {
  useTranslation();
  const records = useGet(
    w.request,
    ep.employeeAbsences,
    w.canManage || w.membership.employeeId === employee ? [employee, undefined] : null,
  );
  const form = useForm(
    async (d) => {
      await w.request(ep.recordEmployeeAbsence, [
        employee,
        {
          start: value(d, "start"),
          end: value(d, "end"),
          kind: choice(
            value(d, "kind"),
            "maternity",
            "childcare",
            "birth_childcare",
            "caregiving",
            "child_nursing",
            "care_leave",
            "menstrual",
            "special",
            "occupational_injury",
            "company_shutdown",
            "personal_sickness",
          ),
          paid: value(d, "paid") === "paid",
          companyDeemsAttendance: value(d, "deemed") === "on",
          reference: value(d, "reference"),
          unit: "day",
          secondsPerDay: null,
        },
        undefined,
      ]);
      records.reload();
    },
    { message: t("休業を年休とは別に記録しました。") },
  );
  const cancel = useForm(
    async (d) => {
      await w.request(ep.cancelEmployeeAbsence, [
        employee,
        { id: value(d, "id"), reason: value(d, "reason") },
        undefined,
      ]);
      records.reload();
    },
    { message: t("取消しを記録しました。") },
  );
  return (
    <Panel
      title={t("年休以外の休暇・休業")}
      description={t(
        "取得資格と就業規則を確認した担当者が記録します。年休残高は消費しません。有給・無給と出勤率の扱いを区別します。",
      )}
    >
      <LoadState {...records} />
      {records.data?.map((a) => (
        <p key={a.id}>
          {a.start}〜{a.end}　{absenceLabels()[a.kind] ?? t("休業")}　{a.paid ? t("有給") : t("無給")}
          {a.cancelledAt ? t("（取消し）") : ""}
        </p>
      ))}
      {w.canManage && (
        <>
          <form aria-label={t("休業記録")} onSubmit={form.onSubmit}>
            <div className="form-grid">
              <Field label={t("休暇・休業の種類")}>
                <select name="kind">
                  {Object.entries(absenceLabels()).map(([kind, label]) => (
                    <option key={kind} value={kind}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("開始日")}>
                <input name="start" type="date" required defaultValue={today()} />
              </Field>
              <Field label={t("終了日")}>
                <input name="end" type="date" required defaultValue={today()} />
              </Field>
              <Field label={t("就業規則上の賃金")}>
                <select name="paid">
                  <option value="unpaid">{t("無給")}</option>
                  <option value="paid">{t("有給")}</option>
                </select>
              </Field>
            </div>
            <label className="check-field">
              <input type="checkbox" name="deemed" />
              {t("会社の上乗せ規程で出勤扱いにする")}
            </label>
            <p className="field-help">
              {t("産休・育児休業・介護休業・業務上傷病の法定みなし出勤は、このチェックにかかわらず適用します。")}
            </p>
            <Field label={t("資格・期間・会社規程を確認した資料")}>
              <input name="reference" required maxLength={700} />
            </Field>
            <Submit busy={form.busy}>{t("確認して休業を記録")}</Submit>
            <FormStatus form={form} />
          </form>
          {records.data?.some((a) => !a.cancelledAt) && (
            <form onSubmit={cancel.onSubmit}>
              <Field label={t("取消す記録")}>
                <select name="id">
                  {records.data
                    .filter((a) => !a.cancelledAt)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.start}〜{a.end}　{absenceLabels()[a.kind] ?? t("休業")}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label={t("取消し理由")}>
                <input name="reason" required maxLength={1000} />
              </Field>
              <Submit busy={cancel.busy}>{t("記録を取消し")}</Submit>
              <FormStatus form={cancel} />
            </form>
          )}
        </>
      )}
    </Panel>
  );
}
function Closing({ workspace: w }: { workspace: Workspace }) {
  useTranslation();
  const [lastExport, setLastExport] = useState<{
    workplaceId: string;
    month: string;
    closingSeq: number;
    hash: string;
  } | null>(null);
  const org = useGet(w.request, ep.organization, [undefined]);
  const [workplaceId, setWorkplace] = useState(""),
    [month, setMonth] = useState(today().slice(0, 7));
  const selected = workplaceId || org.data?.workplaces[0]?.id || "";
  const period = { workplaceId: selected, month };
  const closing = useGet(w.request, ep.operationClosing, selected ? [period, undefined] : null);
  const form = useForm(
    async (d) => {
      await w.request(ep.closeAttendance, [
        {
          ...period,
          specialClauseActivations: w.employees
            .filter((e) => value(d, `special:${e.id}`) === "on")
            .map((e) => ({
              employeeId: e.id,
              periodStart: value(d, `special:${e.id}:periodStart`),
              reference: value(d, `special:${e.id}:reference`),
              temporaryReason: value(d, `special:${e.id}:temporaryReason`),
              procedureAt: Date.parse(value(d, `special:${e.id}:procedureAt`) + "+09:00") / 1000,
              procedureContent: value(d, `special:${e.id}:procedureContent`),
              procedureParties: value(d, `special:${e.id}:procedureParties`),
              healthMeasureReference: value(d, `special:${e.id}:healthMeasureReference`),
            })),
          ...(value(d, "laborHistoryReference") ? { laborHistoryReference: value(d, "laborHistoryReference") } : {}),
          ...(value(d, "reviewedViolationReason")
            ? { reviewedViolationReason: value(d, "reviewedViolationReason") }
            : {}),
        },
        undefined,
      ]);
      closing.reload();
    },
    { message: t("月度を確定しました。") },
  );
  const reopen = useForm(
    async (d) => {
      if (!closing.data?.version) return;
      await w.request(ep.reopenAttendance, [
        { ...period, reason: value(d, "reason"), expectedVersion: closing.data.version },
        undefined,
      ]);
      closing.reload();
    },
    { message: t("理由を記録して解除しました。修正後は再承認・再締めが必要です。") },
  );
  const exported = useForm(
    async (d) => {
      const file = await w.request(ep.payrollFile, [
        { ...period, ...(value(d, "seq") ? { closingSeq: Number(value(d, "seq")) } : {}) },
        undefined,
      ]);
      download(file);
      setLastExport({ ...period, closingSeq: file.closingSeq, hash: file.hash });
    },
    { message: t("確定版の給与CSVを出力しました。時間数の単位は秒です。") },
  );
  return (
    <>
      <LoadState {...org} />
      <div className="form-grid">
        <Field label={t("事業場")}>
          <select value={selected} onChange={(e) => setWorkplace(e.currentTarget.value)}>
            {org.data?.workplaces.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("対象月度")}>
          <input type="month" required value={month} onChange={(e) => setMonth(e.currentTarget.value)} />
        </Field>
      </div>
      <LoadState {...closing} />
      {selected && (
        <Panel
          title={t("月度の締め")}
          description={t(
            "勤務記録の不足・未承認を解消してから締めます。休憩不足等の事実は別担当者が対応と理由を記録します。過去の確定値は上書きしません。",
          )}
        >
          <p>
            {closing.data?.isClosed
              ? t("確定済み（締め連番 {{value1}}）", { value1: closing.data.closingSeq ?? "—" })
              : t("未確定")}
          </p>
          {!closing.data?.isClosed ? (
            <form onSubmit={form.onSubmit}>
              <Field
                label={t("他社雇用歴の確認資料")}
                help={t(
                  "最近入社した人は、前職・副業の時間がないことを確認した資料の参照先を入力してください。他社時間がある場合はこの自動締めの対象外です。",
                )}
              >
                <input name="laborHistoryReference" maxLength={1000} />
              </Field>
              <p>
                {t(
                  "日別・休日・対象者の条件は「設定」または下の「36協定の設定」から登録します。締めでは保存した条件と実績を照合します。",
                )}
              </p>
              <Field
                label={t("実績を保持して確定する例外確認理由")}
                help={t(
                  "実際に休めなかった休憩や既発生の上限超過は、架空の実績で解消せず、担当者が事実と対応を確認して理由を記録します。記録不足や未確認の解釈はこの欄で解除できません。",
                )}
              >
                <textarea name="reviewedViolationReason" maxLength={1000} />
              </Field>
              <details>
                <summary>{t("特別条項を発動した従業員の資料を記録")}</summary>
                <p>
                  {t(
                    "一般限度を超える場合に記録します。初超過日の当日中の前後関係は自動確認できません。資料不足・事後手続は例外理由を付けても適法な発動にはなりません。",
                  )}
                </p>
                {w.employees.map((e) => (
                  <fieldset key={e.id}>
                    <legend>
                      {e.employeeCode}　{e.name}
                    </legend>
                    <label className="check-field">
                      <input type="checkbox" name={`special:${e.id}`} />
                      {t("この人の発動資料を記録する")}
                    </label>
                    <div className="form-grid">
                      <Field label={t("36協定の対象月初日")}>
                        <input type="date" name={`special:${e.id}:periodStart`} defaultValue={`${month}-01`} />
                      </Field>
                      <Field label={t("資料の参照先")}>
                        <input name={`special:${e.id}:reference`} maxLength={1000} />
                      </Field>
                      <Field label={t("臨時的な特別の事情")}>
                        <textarea name={`special:${e.id}:temporaryReason`} maxLength={2000} />
                      </Field>
                      <Field label={t("手続の日時（日本時間）")}>
                        <input type="datetime-local" step="1" name={`special:${e.id}:procedureAt`} />
                      </Field>
                      <Field label={t("行った手続の内容")}>
                        <textarea name={`special:${e.id}:procedureContent`} maxLength={2000} />
                      </Field>
                      <Field label={t("手続の相手方")}>
                        <input name={`special:${e.id}:procedureParties`} maxLength={500} />
                      </Field>
                      <Field label={t("健康福祉確保措置を確認した資料")}>
                        <input name={`special:${e.id}:healthMeasureReference`} maxLength={1000} />
                      </Field>
                    </div>
                  </fieldset>
                ))}
              </details>
              <Submit busy={form.busy}>{t("点検して締める")}</Submit>
              <FormStatus form={form} />
            </form>
          ) : (
            <form onSubmit={reopen.onSubmit}>
              <Field label={t("締め解除の理由")}>
                <textarea name="reason" required maxLength={1000} />
              </Field>
              <Submit busy={reopen.busy}>{t("理由を記録して解除")}</Submit>
              <FormStatus form={reopen} />
            </form>
          )}
          <h3>{t("締め履歴・給与出力")}</h3>
          {closing.data?.events.map((e) => (
            <p key={e.seq}>
              {e.seq}：{e.kind === "close" ? t("確定") : t("解除")} {e.reason ?? ""}
            </p>
          ))}
          {closing.data?.events.some((e) => e.kind === "close") && (
            <form onSubmit={exported.onSubmit}>
              <Field label={t("出力する確定版")}>
                <select name="seq">
                  {closing.data.events
                    .filter((e) => e.kind === "close")
                    .toReversed()
                    .map((e) => (
                      <option key={e.seq} value={e.seq}>
                        {t("締め連番 {{value1}}", { value1: e.seq })}
                      </option>
                    ))}
                </select>
              </Field>
              <Submit busy={exported.busy}>{t("給与CSVをダウンロード")}</Submit>
              <FormStatus form={exported} />
            </form>
          )}
        </Panel>
      )}
      {selected && closing.data?.events.some((e) => e.kind === "close") && (
        <PayrollHandoffPanel
          key={`${selected}:${month}:${closing.data.version}`}
          workspace={w}
          period={period}
          versions={closing.data.events.filter((e) => e.kind === "close").map((e) => e.seq)}
          exported={lastExport?.workplaceId === selected && lastExport.month === month ? lastExport : null}
        />
      )}
      {selected && <AgreementSettingsPanel key={`agreement:${selected}`} workspace={w} workplaceId={selected} />}
    </>
  );
}
function Members({ workspace: w }: { workspace: Workspace }) {
  useTranslation();
  const list = useGet(w.request, ep.operationMembers, [undefined]);
  const form = useForm(
    async (d) => {
      const id = value(d, "id"),
        m = list.data?.find((v) => v.id === id);
      if (!m) return;
      const action = value(d, "action");
      await w.request(ep.changeOperationMember, [
        id,
        {
          expectedVersion: m.version,
          ...(action === "link"
            ? { employeeId: value(d, "employeeId") || null }
            : action === "suspend"
              ? { suspend: true }
              : action === "resume"
                ? { suspend: false }
                : { roles: [choice(value(d, "role"), "admin", "hr", "advisor", "member")] }),
        },
        undefined,
      ]);
      list.reload();
    },
    { message: t("所属を更新しました。停止・変更後は次の操作から反映されます。") },
  );
  return (
    <Panel
      title={t("会社へのアクセスを管理")}
      description={t(
        "退職・契約終了時は所属を停止してください。自分自身は、未紐付けの場合の初回の従業員設定ができます。権限変更や紐付けの差替えは別の管理者に依頼してください。",
      )}
    >
      <LoadState {...list} />
      <form onSubmit={form.onSubmit}>
        <Field label={t("対象の利用者")}>
          <select name="id" required>
            {list.data?.map((m) => (
              <option key={m.id} value={m.id}>
                {w.employees.find((e) => e.id === m.employeeId)?.name ?? t("外部・未紐付けの利用者")}　
                {m.userName ?? m.email ?? t("氏名未登録")}　{m.email ?? ""}　
                {m.suspendedAt ? t("停止中") : m.roles.join("・")}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("操作")}>
          <select name="action">
            <option value="link">{t("従業員の紐付け")}</option>
            <option value="roles">{t("権限を変更")}</option>
            <option value="suspend">{t("会社へのアクセスを停止")}</option>
            <option value="resume">{t("会社へのアクセスを再開")}</option>
          </select>
        </Field>
        <Field label={t("紐付ける従業員")}>
          <select name="employeeId">
            <option value="">{t("紐付けを解除（他の利用者のみ）")}</option>
            {w.employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.employeeCode}　{e.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("変更後の権限")}>
          <select name="role">
            <option value="member">{t("従業員")}</option>
            <option value="hr">{t("労務担当")}</option>
            <option value="advisor">{t("閲覧のみの専門家")}</option>
            <option value="admin">{t("管理者")}</option>
          </select>
        </Field>
        <Submit busy={form.busy}>{t("所属を更新")}</Submit>
        <FormStatus form={form} />
      </form>
    </Panel>
  );
}
