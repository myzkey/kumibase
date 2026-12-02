import { useState } from "react";

import type { Workspace } from "../../../entities/workspace/index.ts";
import * as ep from "../../../shared/api/index.ts";
import type { AgreementConditionsRecord, OperationAgreements200Item } from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { duration, timeAmountPattern, timeSeconds, timestamp } from "../../../shared/lib/format/index.ts";
import { useForm, value } from "../../../shared/lib/forms/index.ts";
import { Field, FormStatus, LoadState, Notice, Panel, Submit } from "../../../shared/ui/index.ts";

function TimeAmount({ label, name, seconds, help }: { label: string; name: string; seconds: number; help?: string }) {
  useTranslation();
  return (
    <Field label={label} {...(help ? { help } : {})}>
      <input
        name={name}
        type="text"
        inputMode="text"
        pattern={timeAmountPattern}
        placeholder="03:00"
        required
        defaultValue={duration(seconds)}
      />
    </Field>
  );
}

export function AgreementSettingsPanel({ workspace: w, workplaceId }: { workspace: Workspace; workplaceId: string }) {
  useTranslation();
  const list = useGet(w.request, ep.operationAgreements, [{ workplaceId }, undefined]);
  const [selected, setSelected] = useState("");
  const agreement = list.data?.find((a) => a.id === selected) ?? (selected ? undefined : list.data?.at(-1));
  const registration = useForm(
    async (d) => {
      const created = await w.request(ep.saveOvertimeAgreement, [
        {
          workplaceId,
          periodStart: value(d, "start"),
          filedOn: value(d, "filed"),
          generalMonthly: Math.round(Number(value(d, "monthly")) * 3600),
          generalAnnual: Math.round(Number(value(d, "annual")) * 3600),
          special:
            value(d, "specialAgreement") === "on"
              ? {
                  monthlyWithHoliday: Math.round(Number(value(d, "specialMonthly")) * 3600),
                  annual: Math.round(Number(value(d, "specialAnnual")) * 3600),
                  maxMonthsOverGeneral: Number(value(d, "specialMonths")),
                }
              : null,
        },
        undefined,
      ]);
      setSelected(created.id);
      list.reload();
    },
    { message: t("36協定を登録しました。続けて日別・休日・対象者の条件を設定してください。") },
  );
  return (
    <div role="group" aria-label={t("36協定の設定")}>
      <Panel
        title={t("36協定の設定")}
        description={t(
          "事業場ごとの届出内容と会社の条件を保存し、実際の勤務と照合します。法定上限は会社設定で引き上げられません。",
        )}
      >
        <LoadState {...list} />
        <details open={!list.data?.length}>
          <summary>{t("届出済みの36協定を登録")}</summary>
          <p>{t("ここでの登録は労基署への届出ではありません。対象期間・数値を協定原本と照合してください。")}</p>
          <form aria-label={t("36協定登録")} onSubmit={registration.onSubmit}>
            <div className="form-grid">
              <Field label={t("協定の起算日")}>
                <input name="start" type="date" required />
              </Field>
              <Field label={t("届出日")}>
                <input name="filed" type="date" required />
              </Field>
              <Field label={t("月の時間外上限（時間）")}>
                <input name="monthly" type="number" min="0" max="45" step="0.01" defaultValue="45" required />
              </Field>
              <Field label={t("年の時間外上限（時間）")}>
                <input name="annual" type="number" min="0" max="360" step="0.01" defaultValue="360" required />
              </Field>
            </div>
            <details>
              <summary>{t("特別条項の上限を登録")}</summary>
              <label className="check-field">
                <input name="specialAgreement" type="checkbox" />
                {t("届出済み協定に特別条項がある")}
              </label>
              <div className="form-grid">
                <Field label={t("休日労働を含む単月上限（時間）")}>
                  <input name="specialMonthly" type="number" min="0" max="99.99" step="0.01" defaultValue="99" />
                </Field>
                <Field label={t("特別条項の年間上限（時間）")}>
                  <input name="specialAnnual" type="number" min="0" max="720" step="0.01" defaultValue="720" />
                </Field>
                <Field label={t("一般限度を超えられる月数")}>
                  <input name="specialMonths" type="number" min="0" max="6" defaultValue="6" />
                </Field>
              </div>
            </details>
            <Submit busy={registration.busy}>{t("届出内容を登録")}</Submit>
            <FormStatus form={registration} />
          </form>
        </details>
        {Boolean(list.data?.length) && (
          <Field label={t("条件を設定する36協定")}>
            <select value={agreement?.id ?? selected} onChange={(e) => setSelected(e.currentTarget.value)}>
              {list.data?.map((a) => (
                <option key={a.id} value={a.id}>
                  {t("{{value1}}〜{{value2}}（終端日は含まない）／月{{value3}}時間・年{{value4}}時間", {
                    value1: a.periodStart,
                    value2: a.periodEnd,
                    value3: a.general.monthly / 3600,
                    value4: a.general.annual / 3600,
                  })}
                </option>
              ))}
            </select>
          </Field>
        )}
      </Panel>
      {agreement && <ConditionEditor key={agreement.id} workspace={w} agreement={agreement} />}
    </div>
  );
}

function ConditionEditor({ workspace: w, agreement }: { workspace: Workspace; agreement: OperationAgreements200Item }) {
  useTranslation();
  const state = useGet(w.request, ep.agreementConditionHistory, [agreement.id, undefined]);
  const [savedVersion, setSavedVersion] = useState<number | null>(null);
  return (
    <Panel
      title={t("日別・休日労働・対象者の条件")}
      description={t(
        "同じ条件を適用する従業員を選び、協定原本に記載された数値・時間帯を設定します。変更前の版と理由は履歴に残ります。",
      )}
    >
      <LoadState {...state} />
      {savedVersion !== null && (
        <Notice tone="success">{t("条件の第{{value1}}版を保存しました。", { value1: savedVersion })}</Notice>
      )}
      {state.loaded && state.data && (
        <>
          {!state.data.current && (
            <Notice>
              {t("条件が未設定です。時間外・法定休日労働がある月は、ここで設定を完了するまで締めできません。")}
            </Notice>
          )}
          <ConditionForm
            key={state.data.current?.version ?? "initial"}
            workspace={w}
            agreement={agreement}
            current={state.data.current}
            saved={(version) => {
              setSavedVersion(version);
              state.reload();
            }}
          />
          <button type="button" className="secondary" onClick={state.reload}>
            {t("最新の条件を読み直す")}
          </button>
          <details>
            <summary>{t("設定履歴（{{value1}}件）", { value1: state.data.history.length })}</summary>
            {state.data.history.toReversed().map((row) => (
              <article key={row.version} className="panel">
                <h3>{t("条件の第{{value1}}版", { value1: row.version })}</h3>
                <p>
                  {t("{{value1}} ／ 変更者：{{value2}}", {
                    value1: timestamp(row.recordedAt, "Asia/Tokyo"),
                    value2: row.recordedBy,
                  })}
                </p>
                <p>
                  {t("1日の時間外：{{value1}}{{value2}}", {
                    value1: duration(row.conditions.generalDailyOvertimeSeconds),
                    value2:
                      row.conditions.specialDailyOvertimeSeconds !== null
                        ? t(" ／ 特別日別値：{{value1}}", {
                            value1: duration(row.conditions.specialDailyOvertimeSeconds),
                          })
                        : "",
                  })}
                </p>
                <p>
                  {t("対象：{{value1}}", {
                    value1:
                      row.conditions.employeeIds === null
                        ? t("事業場の全従業員")
                        : row.conditions.employeeIds
                            .map((id) => w.employees.find((e) => e.id === id)?.name ?? t("登録済み従業員"))
                            .join("、"),
                  })}
                </p>
                <p>
                  {row.conditions.holidayWork
                    ? t("休日労働：1月{{value1}}日まで、1日{{value2}}まで、{{value3}}", {
                        value1: row.conditions.holidayWork.maxDaysPerMonth,
                        value2: duration(row.conditions.holidayWork.maxSecondsPerDay),
                        value3: row.conditions.holidayWork.windows
                          .map((window) => `${duration(window.start)}〜${duration(window.end)}`)
                          .join(" ／ "),
                      })
                    : t("休日労働：許可しない")}
                </p>
                <p>{t("協定原本：{{value1}}", { value1: row.reference })}</p>
                <p>{t("登録・変更理由：{{value1}}", { value1: row.reason })}</p>
              </article>
            ))}
          </details>
        </>
      )}
    </Panel>
  );
}

function ConditionForm({
  workspace: w,
  agreement,
  current,
  saved,
}: {
  workspace: Workspace;
  agreement: OperationAgreements200Item;
  current: AgreementConditionsRecord | null;
  saved: (version: number) => void;
}) {
  useTranslation();
  const c = current?.conditions;
  const [selectedOnly, setSelectedOnly] = useState(c?.employeeIds !== null && c?.employeeIds !== undefined);
  const [holidayAllowed, setHolidayAllowed] = useState(Boolean(c?.holidayWork));
  const [specialDaily, setSpecialDaily] = useState(
    c?.specialDailyOvertimeSeconds !== null && c?.specialDailyOvertimeSeconds !== undefined,
  );
  const [windows, setWindows] = useState((c?.holidayWork?.windows ?? [{ start: 32400, end: 64800 }]).map((_, i) => i));
  const form = useForm(async (d) => {
    const conditions = {
      generalDailyOvertimeSeconds: timeSeconds(value(d, "generalDaily")),
      specialDailyOvertimeSeconds: specialDaily ? timeSeconds(value(d, "specialDaily")) : null,
      employeeIds: selectedOnly ? d.getAll("employeeIds").map(String) : null,
      holidayWork: holidayAllowed
        ? {
            maxDaysPerMonth: Number(value(d, "holidayDays")),
            maxSecondsPerDay: timeSeconds(value(d, "holidayDaily")),
            windows: windows.map((id) => ({
              start: timeSeconds(value(d, `window:${id}:start`)),
              end: timeSeconds(value(d, `window:${id}:end`)),
            })),
          }
        : null,
    };
    const result = await w.request(ep.saveAgreementConditions, [
      agreement.id,
      {
        expectedVersion: current?.version ?? null,
        conditions,
        reference: value(d, "reference"),
        reason: value(d, "reason"),
      },
      undefined,
    ]);
    saved(result.version);
  });
  return (
    <form aria-label={t("36協定の条件設定")} onSubmit={form.onSubmit}>
      <div className="form-grid">
        <TimeAmount
          label={t("1日の時間外上限（時:分:秒）")}
          name="generalDaily"
          seconds={c?.generalDailyOvertimeSeconds ?? 7200}
          help={t("通常の協定値。3時間30分なら03:30。時間外を認めない場合は00:00。")}
        />
        {agreement.special && (
          <label className="check-field">
            <input type="checkbox" checked={specialDaily} onChange={(e) => setSpecialDaily(e.currentTarget.checked)} />
            {t("特別条項に別の日別上限がある")}
          </label>
        )}
        {specialDaily && (
          <TimeAmount
            label={t("特別条項の1日上限（時:分:秒）")}
            name="specialDaily"
            seconds={c?.specialDailyOvertimeSeconds ?? 14400}
            help={t(
              "使用する月は発動手続の記録も必要です。日別値だけを超えたことを理由に、月の一般限度を超えた回数は増やしません。",
            )}
          />
        )}
      </div>
      <fieldset>
        <legend>{t("この条件の対象従業員")}</legend>
        <label className="check-field">
          <input type="radio" name="scope" checked={!selectedOnly} onChange={() => setSelectedOnly(false)} />
          {t("事業場の全従業員")}
        </label>
        <label className="check-field">
          <input type="radio" name="scope" checked={selectedOnly} onChange={() => setSelectedOnly(true)} />
          {t("従業員を指定する")}
        </label>
        {selectedOnly && (
          <div className="form-grid">
            {w.employees.map((e) => (
              <label key={e.id} className="check-field">
                <input
                  type="checkbox"
                  name="employeeIds"
                  value={e.id}
                  defaultChecked={c?.employeeIds?.includes(e.id) ?? false}
                />
                {e.employeeCode}　{e.name}
              </label>
            ))}
          </div>
        )}
      </fieldset>
      <fieldset>
        <legend>{t("法定休日の労働条件")}</legend>
        <label className="check-field">
          <input
            type="checkbox"
            checked={holidayAllowed}
            onChange={(e) => setHolidayAllowed(e.currentTarget.checked)}
          />
          {t("協定で法定休日労働を認めている")}
        </label>
        {holidayAllowed && (
          <>
            <div className="form-grid">
              <Field label={t("36協定の1月に働ける法定休日の日数")}>
                <input
                  name="holidayDays"
                  type="number"
                  min="1"
                  max="31"
                  required
                  defaultValue={c?.holidayWork?.maxDaysPerMonth ?? 1}
                />
              </Field>
              <TimeAmount
                label={t("法定休日の1日労働上限（時:分:秒）")}
                name="holidayDaily"
                seconds={c?.holidayWork?.maxSecondsPerDay ?? 28800}
              />
            </div>
            <p>
              {t(
                "働ける時間帯を暦日内で設定します。深夜をまたぐ許可は「00:00〜05:00」と「22:00〜24:00」のように分けて入力してください。実際の休憩は労働時間に含めません。",
              )}
            </p>
            {windows.map((id, index) => (
              <div key={id} className="form-grid">
                <TimeAmount
                  label={t("許容時間帯{{value1}}の開始", { value1: index + 1 })}
                  name={`window:${id}:start`}
                  seconds={c?.holidayWork?.windows[id]?.start ?? 32400}
                />
                <TimeAmount
                  label={t("許容時間帯{{value1}}の終了", { value1: index + 1 })}
                  name={`window:${id}:end`}
                  seconds={c?.holidayWork?.windows[id]?.end ?? 64800}
                />
                {windows.length > 1 && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setWindows((old) => old.filter((v) => v !== id))}
                  >
                    {t("許容時間帯{{value1}}を削除", { value1: index + 1 })}
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              className="secondary"
              disabled={windows.length >= 8}
              onClick={() => setWindows((old) => [...old, Math.max(...old) + 1])}
            >
              {t("許容時間帯を追加")}
            </button>
          </>
        )}
      </fieldset>
      <Field label={t("協定原本の名称・版・保管先")}>
        <input name="reference" required maxLength={1000} defaultValue={current?.reference ?? ""} />
      </Field>
      <Field
        label={t("条件の登録・変更理由")}
        help={t("修正時も以前の条件は上書きせず履歴に残ります。影響する月が締め済みなら、先に解除してください。")}
      >
        <textarea name="reason" required maxLength={1000} />
      </Field>
      <Submit busy={form.busy}>{t("協定条件を保存")}</Submit>
      <FormStatus form={form} />
    </form>
  );
}
