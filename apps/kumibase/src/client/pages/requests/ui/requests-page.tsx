import { useState } from "react";

import { EmployeeSelect } from "../../../entities/employee/index.ts";
import type { Workspace } from "../../../entities/workspace/index.ts";
import * as ep from "../../../shared/api/index.ts";
import type { AttendanceRequest } from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation, intlLocale } from "../../../shared/i18n/index.ts";
import { today } from "../../../shared/lib/format/index.ts";
import { choice, useForm, value } from "../../../shared/lib/forms/index.ts";
import { requestReplayKey, clearRequestReplayKey } from "../../../shared/lib/request-replay/index.ts";
import { Field, FormStatus, LoadState, Notice, PageTitle, Panel, Submit } from "../../../shared/ui/index.ts";

export function RequestsPage({
  workspace,
  employee,
  onEmployeeChange,
}: {
  workspace: Workspace;
  employee: string;
  onEmployeeChange: (id: string) => void;
}) {
  useTranslation();
  return (
    <>
      <PageTitle
        title={t("申請・承認")}
        description={t("修正前の記録と判断の履歴を残し、確認した内容を確定します。")}
      />
      <EmployeeSelect employees={workspace.employees} value={employee} onChange={onEmployeeChange} />
      {employee && <Requests key={employee} workspace={workspace} employee={employee} />}
    </>
  );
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
