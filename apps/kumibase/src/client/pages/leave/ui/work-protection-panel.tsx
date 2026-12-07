import { useState } from "react";

import type { Workspace } from "../../../entities/workspace/index.ts";
import * as ep from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { today } from "../../../shared/lib/format/index.ts";
import { checked, choice, optional, useForm, value } from "../../../shared/lib/forms/index.ts";
import { Field, FormStatus, LoadState, Panel, Submit } from "../../../shared/ui/index.ts";

type Conditions = NonNullable<ep.WorkProtectionConditions>;
type Restriction = Conditions["restrictions"][number];
const kinds = () => ({
  no_prescribed_overtime: t("所定外労働の免除"),
  no_statutory_overtime: t("法定時間外労働の禁止"),
  no_holiday_work: t("休日労働の禁止"),
  no_night_work: t("深夜業の禁止"),
  overtime_24_150: t("時間外労働の制限（月24時間・年150時間）"),
  no_work: t("就業禁止期間"),
});
const bases = () => ({
  maternity: t("妊産婦の保護"),
  childcare: t("育児による制限"),
  caregiving: t("介護による制限"),
  company: t("会社の上乗せ条件"),
});
export function WorkProtectionPanel({
  workspace,
  employeeId,
  onSaved,
}: {
  workspace: Workspace;
  employeeId: string;
  onSaved: () => void;
}) {
  useTranslation();
  const resource = useGet(workspace.request, ep.employeeWorkProtection, [employeeId, undefined]);
  return (
    <details>
      <summary>{t("個別就業制限・産休条件")}</summary>
      <Panel title={t("個別就業制限・産休条件")}>
        <p className="field-help">
          {t(
            "本人の申出・資格・対象業務を確認して記録します。実際の打刻は残し、違反や判定資料の不足がある場合は締めを保留します。",
          )}
        </p>
        <LoadState {...resource} />
        {resource.data &&
          (workspace.canManage ? (
            <ProtectionForm
              key={resource.data.version ?? "new"}
              workspace={workspace}
              data={resource.data}
              saved={() => {
                resource.reload();
                onSaved();
              }}
            />
          ) : (
            <>
              <p>{resource.data.conditions?.reference ?? t("個別条件は未登録です。")}</p>
              {resource.data.conditions?.restrictions.map((r, index) => (
                <p key={index}>
                  {kinds()[r.kind]} / {r.start} 〜 {r.end}
                </p>
              ))}
              {resource.data.maternityPeriod && (
                <p>
                  {t("産休の期間")}：{resource.data.maternityPeriod.start ?? "—"} 〜 {resource.data.maternityPeriod.end}
                </p>
              )}
            </>
          ))}
      </Panel>
    </details>
  );
}
function ProtectionForm({
  workspace,
  data,
  saved,
}: {
  workspace: Workspace;
  data: ep.EmployeeWorkProtection;
  saved: () => void;
}) {
  useTranslation();
  const [restrictions, setRestrictions] = useState<Restriction[]>(data.conditions?.restrictions ?? []);
  const maternity = data.conditions?.maternity;
  const [hasMaternity, setHasMaternity] = useState(Boolean(maternity));
  const update = (index: number, patch: Partial<Restriction>) =>
    setRestrictions((rows) => rows.map((row, i) => (i === index ? Object.assign({}, row, patch) : row)));
  const form = useForm(async (fd) => {
    const conditions: Conditions = {
      reference: value(fd, "reference"),
      restrictions,
      maternity: hasMaternity
        ? {
            dueDate: value(fd, "dueDate"),
            birthDate: optional(fd, "birthDate"),
            multipleBirths: checked(fd, "multipleBirths"),
            prenatalStart: optional(fd, "prenatalStart"),
            requestedOn: optional(fd, "maternityRequestedOn"),
            earlyReturnDate: optional(fd, "earlyReturnDate"),
            medicalDate: optional(fd, "medicalDate"),
            medicalReference: optional(fd, "medicalReference"),
            dutiesReference: optional(fd, "dutiesReference"),
            paid: checked(fd, "paid"),
            contractTreatment:
              value(fd, "contractTreatment") === "credit"
                ? "credit"
                : value(fd, "contractTreatment") === "exclude"
                  ? "exclude"
                  : "unchanged",
          }
        : null,
    };
    await workspace.request(ep.saveEmployeeWorkProtection, [
      data.employeeId,
      { expectedVersion: data.version, conditions },
      undefined,
    ]);
    saved();
  });
  return (
    <form aria-label={t("個別就業制限・産休条件")} onSubmit={form.onSubmit}>
      <fieldset disabled={form.busy}>
        <Field label={t("申出・資格確認・会社規程の根拠")}>
          <textarea name="reference" required maxLength={1000} defaultValue={data.conditions?.reference ?? ""} />
        </Field>
        {restrictions.map((r, index) => (
          <fieldset key={index}>
            <legend>{t("就業制限 {{value1}}", { value1: index + 1 })}</legend>
            <div className="form-grid">
              <Field label={t("制限の種類")}>
                <select
                  value={r.kind}
                  onChange={(e) =>
                    update(index, {
                      kind: choice(
                        e.currentTarget.value,
                        "no_prescribed_overtime",
                        "no_statutory_overtime",
                        "no_holiday_work",
                        "no_night_work",
                        "overtime_24_150",
                        "no_work",
                      ),
                    })
                  }
                >
                  {Object.entries(kinds()).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("制限の根拠区分")}>
                <select
                  value={r.basis}
                  onChange={(e) =>
                    update(index, {
                      basis: choice(e.currentTarget.value, "maternity", "childcare", "caregiving", "company"),
                    })
                  }
                >
                  {Object.entries(bases()).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t("開始日")}>
                <input
                  type="date"
                  required
                  value={r.start}
                  onChange={(e) => update(index, { start: e.currentTarget.value })}
                />
              </Field>
              <Field label={t("終了日")}>
                <input
                  type="date"
                  required
                  value={r.end}
                  onChange={(e) => update(index, { end: e.currentTarget.value })}
                />
              </Field>
              <Field label={t("本人の申出日")}>
                <input
                  type="date"
                  required
                  max={today()}
                  value={r.requestedOn}
                  onChange={(e) => update(index, { requestedOn: e.currentTarget.value })}
                />
              </Field>
              <Field label={t("対象の子の生年月日")}>
                <input
                  type="date"
                  required={r.basis === "childcare"}
                  value={r.childBirthDate ?? ""}
                  onChange={(e) => update(index, { childBirthDate: e.currentTarget.value || null })}
                />
              </Field>
              <Field label={t("年150時間の集計開始日")}>
                <input
                  type="date"
                  required={r.kind === "overtime_24_150"}
                  value={r.annualStart ?? ""}
                  onChange={(e) => update(index, { annualStart: e.currentTarget.value || null })}
                />
              </Field>
            </div>
            <Field label={t("対象資格・申出書の参照")}>
              <input
                required
                maxLength={1000}
                value={r.reference}
                onChange={(e) => update(index, { reference: e.currentTarget.value })}
              />
            </Field>
            <button type="button" onClick={() => setRestrictions((rows) => rows.filter((_, i) => i !== index))}>
              {t("この就業制限を外す")}
            </button>
          </fieldset>
        ))}
        <button
          type="button"
          disabled={restrictions.length >= 50}
          onClick={() =>
            setRestrictions((rows) => [
              ...rows,
              {
                kind: "no_prescribed_overtime",
                basis: "company",
                start: today(),
                end: today(),
                requestedOn: today(),
                reference: "",
                childBirthDate: null,
                annualStart: null,
              },
            ])
          }
        >
          {t("就業制限を追加")}
        </button>
        <label className="check-field">
          <input type="checkbox" checked={hasMaternity} onChange={(e) => setHasMaternity(e.currentTarget.checked)} />
          {t("産前産後休業の期間を管理する")}
        </label>
        {hasMaternity && (
          <fieldset>
            <legend>{t("産休・復職の条件")}</legend>
            <div className="form-grid">
              <Field label={t("出産予定日")}>
                <input name="dueDate" type="date" required defaultValue={maternity?.dueDate ?? ""} />
              </Field>
              <Field label={t("実際の出生日")}>
                <input name="birthDate" type="date" max={today()} defaultValue={maternity?.birthDate ?? ""} />
              </Field>
              <Field label={t("産前休業の申出開始日")}>
                <input name="prenatalStart" type="date" defaultValue={maternity?.prenatalStart ?? ""} />
              </Field>
              <Field label={t("本人の申出日")}>
                <input
                  name="maternityRequestedOn"
                  type="date"
                  max={today()}
                  defaultValue={maternity?.requestedOn ?? ""}
                />
              </Field>
              <Field label={t("産後6週間経過後の早期復職日")}>
                <input name="earlyReturnDate" type="date" defaultValue={maternity?.earlyReturnDate ?? ""} />
              </Field>
              <Field label={t("医師の確認日")}>
                <input name="medicalDate" type="date" max={today()} defaultValue={maternity?.medicalDate ?? ""} />
              </Field>
            </div>
            <label className="check-field">
              <input name="multipleBirths" type="checkbox" defaultChecked={maternity?.multipleBirths ?? false} />
              {t("多胎妊娠")}
            </label>
            <label className="check-field">
              <input name="paid" type="checkbox" defaultChecked={maternity?.paid ?? false} />
              {t("会社規程上の有給扱い")}
            </label>
            <Field label={t("フレックス契約時間の取扱い")}>
              <select name="contractTreatment" defaultValue={maternity?.contractTreatment ?? "unchanged"}>
                <option value="unchanged">{t("合意した契約時間を維持")}</option>
                <option value="exclude">{t("休業の所定時間を契約時間から除外")}</option>
                <option value="credit">{t("休業の所定時間を契約の充足時間へ算入")}</option>
              </select>
            </Field>
            <Field label={t("医師判断を確認した資料の参照")}>
              <input name="medicalReference" maxLength={1000} defaultValue={maternity?.medicalReference ?? ""} />
            </Field>
            <Field label={t("医師が認めた対象業務の参照")}>
              <input name="dutiesReference" maxLength={1000} defaultValue={maternity?.dutiesReference ?? ""} />
            </Field>
            <p className="field-help">
              {t(
                "診断書の本文や診断名は入力せず、確認済み資料の参照を記録してください。出生日が未確定の期間は予定として扱います。",
              )}
            </p>
            {data.maternityPeriod && (
              <p>
                {t("産休の期間")}：{data.maternityPeriod.start ?? "—"} 〜 {data.maternityPeriod.end}
              </p>
            )}
          </fieldset>
        )}
      </fieldset>
      <Submit busy={form.busy}>{t("個別条件を保存")}</Submit>
      <FormStatus form={form} />
    </form>
  );
}
