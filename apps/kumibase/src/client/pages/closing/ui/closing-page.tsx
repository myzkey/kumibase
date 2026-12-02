import { useState } from "react";

import type { Workspace } from "../../../entities/workspace/index.ts";
import * as ep from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { downloadCsv as download } from "../../../shared/lib/download/index.ts";
import { today } from "../../../shared/lib/format/index.ts";
import { useForm, value } from "../../../shared/lib/forms/index.ts";
import { Field, FormStatus, LoadState, PageTitle, Panel, Submit } from "../../../shared/ui/index.ts";
import { AgreementSettingsPanel } from "../../../widgets/agreement-settings/index.ts";
import { PayrollHandoffPanel } from "./payroll-handoff-panel.tsx";

export function ClosingPage({ workspace }: { workspace: Workspace }) {
  useTranslation();
  return (
    <>
      <PageTitle
        title={t("締め・帳簿・給与出力")}
        description={t("修正前の記録と判断の履歴を残し、確認した内容を確定します。")}
      />
      {workspace.canManage && <Closing workspace={workspace} />}
    </>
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
