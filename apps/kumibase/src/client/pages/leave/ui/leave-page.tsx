import { useState } from "react";

import { EmployeeSelect } from "../../../entities/employee/index.ts";
import type { Workspace } from "../../../entities/workspace/index.ts";
import * as ep from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { downloadCsv as download } from "../../../shared/lib/download/index.ts";
import { today } from "../../../shared/lib/format/index.ts";
import { number, choice, useForm, value } from "../../../shared/lib/forms/index.ts";
import { Link } from "../../../shared/lib/navigation/index.ts";
import { Field, FormStatus, LoadState, Notice, PageTitle, Panel, Submit } from "../../../shared/ui/index.ts";
import { WorkProtectionPanel } from "./work-protection-panel.tsx";

export function LeavePage({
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
      <PageTitle title={t("休暇管理")} description={t("修正前の記録と判断の履歴を残し、確認した内容を確定します。")} />
      <EmployeeSelect employees={workspace.employees} value={employee} onChange={onEmployeeChange} />
      {employee && <Leave key={employee} workspace={workspace} employee={employee} />}
    </>
  );
}
function Leave({ workspace: w, employee }: { workspace: Workspace; employee: string }) {
  useTranslation();
  const [date, setDate] = useState(today);
  const [absenceRevision, setAbsenceRevision] = useState(0);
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
      {(w.canManage || w.membership.employeeId === employee) && (
        <WorkProtectionPanel
          workspace={w}
          employeeId={employee}
          onSaved={() => {
            leave.reload();
            setAbsenceRevision((n) => n + 1);
          }}
        />
      )}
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
      <AbsencesPanel key={absenceRevision} workspace={w} employee={employee} onSaved={leave.reload} />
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
function AbsencesPanel({
  workspace: w,
  employee,
  onSaved,
}: {
  workspace: Workspace;
  employee: string;
  onSaved: () => void;
}) {
  useTranslation();
  const [absenceUnit, setAbsenceUnit] = useState<"day" | "hours">("day");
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
          unit: absenceUnit,
          secondsPerDay: absenceUnit === "hours" ? number(d, "absenceHours") * 3600 : null,
          contractTreatment:
            value(d, "contractTreatment") === "review"
              ? null
              : choice(value(d, "contractTreatment"), "unchanged", "exclude", "credit"),
        },
        undefined,
      ]);
      records.reload();
      onSaved();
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
      onSaved();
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
              <Field label={t("休業の取得単位")}>
                <select
                  name="absenceUnit"
                  value={absenceUnit}
                  onChange={(e) => setAbsenceUnit(choice(e.currentTarget.value, "day", "hours"))}
                >
                  <option value="day">{t("全日")}</option>
                  <option value="hours">{t("時間単位")}</option>
                </select>
              </Field>
              {absenceUnit === "hours" && (
                <Field label={t("1所定日あたりの休業時間（時間）")}>
                  <input name="absenceHours" type="number" min="1" max="24" step="1" defaultValue="1" required />
                </Field>
              )}
              <Field label={t("フレックス契約時間の取扱い")}>
                <select name="contractTreatment" defaultValue="review">
                  <option value="review">{t("未確認（フレックスの見込み・締めは保留）")}</option>
                  <option value="unchanged">{t("合意した契約時間を維持")}</option>
                  <option value="exclude">{t("休業の所定時間を契約時間から除外")}</option>
                  <option value="credit">{t("休業の所定時間を契約の充足時間へ算入")}</option>
                </select>
              </Field>
            </div>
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
          {records.data?.some((a) => !a.cancelledAt && !a.managedByWorkProtection) && (
            <form onSubmit={cancel.onSubmit}>
              <Field label={t("取消す記録")}>
                <select name="id">
                  {records.data
                    .filter((a) => !a.cancelledAt && !a.managedByWorkProtection)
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
