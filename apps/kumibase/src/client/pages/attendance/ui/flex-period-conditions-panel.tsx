import { addDays } from "@kumibase/datetime";
import { useState } from "react";

import type { Workspace } from "../../../entities/workspace/index.ts";
import * as ep from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { duration } from "../../../shared/lib/format/index.ts";
import { useForm, number, value } from "../../../shared/lib/forms/index.ts";
import { Field, FormStatus, LoadState, Panel, Submit } from "../../../shared/ui/index.ts";

export function FlexPeriodConditionsPanel({
  workspace,
  employeeId,
  workplaceId,
  month,
  onSaved,
}: {
  workspace: Workspace;
  employeeId: string;
  workplaceId: string;
  month: string;
  onSaved: () => void;
}) {
  useTranslation();
  const resource = useGet(workspace.request, ep.flexPeriodConditions, [employeeId, { workplaceId, month }, undefined]);
  return (
    <details className="flex-period-conditions">
      <summary>{t("個人のフレックス勤務条件")}</summary>
      <Panel title={t("個人のフレックス勤務条件")}>
        <p className="field-help">
          {t("時短・休職・復職の期間と、清算期間全体で合意した契約時間を登録します。法定総枠は短縮しません。")}
        </p>
        <LoadState {...resource} />
        {resource.data &&
          (workspace.canManage ? (
            <ConditionsForm
              key={`${employeeId}:${workplaceId}:${month}:${resource.data.version}`}
              workspace={workspace}
              data={resource.data}
              saved={() => {
                resource.reload();
                onSaved();
              }}
            />
          ) : (
            <div>
              <p>
                {resource.data.conditions
                  ? t("個別条件の契約時間：{{value1}}", { value1: duration(resource.data.conditions.contractSeconds) })
                  : t("共通の勤務制度を適用しています。")}
              </p>
              {resource.data.conditions?.segments.map((segment) => (
                <p key={segment.start}>
                  {segment.start} 〜 {segment.end} /{" "}
                  {segment.suspended ? t("休業") : duration(segment.standardDaySeconds)}
                </p>
              ))}
            </div>
          ))}
      </Panel>
    </details>
  );
}
function ConditionsForm({
  workspace,
  data,
  saved,
}: {
  workspace: Workspace;
  data: ep.FlexPeriodConditions;
  saved: () => void;
}) {
  useTranslation();
  const [segments, setSegments] = useState<NonNullable<ep.FlexPeriodConditionsInput>["segments"]>(
    data.conditions?.segments ?? [
      { ...data.period, standardDaySeconds: data.defaults.standardDaySeconds, suspended: false },
    ],
  );
  const update = (index: number, patch: Partial<NonNullable<ep.FlexPeriodConditionsInput>["segments"][number]>) =>
    setSegments((rows) => rows.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  const form = useForm(async (fd) => {
    await workspace.request(ep.saveFlexPeriodConditions, [
      data.employeeId,
      {
        expectedVersion: data.version,
        conditions:
          value(fd, "mode") === "default"
            ? null
            : {
                ...data.period,
                contractSeconds: Math.round(number(fd, "contractHours") * 3600),
                reference: value(fd, "reference"),
                segments,
              },
      },
      { workplaceId: data.workplaceId, month: data.month },
      undefined,
    ]);
    saved();
  });
  const [mode, setMode] = useState("individual");
  return (
    <form aria-label={t("個人のフレックス勤務条件")} onSubmit={form.onSubmit}>
      <Field label={t("勤務条件の適用")}>
        <select name="mode" value={mode} onChange={(e) => setMode(e.currentTarget.value)} disabled={form.busy}>
          <option value="individual">{t("この清算期間の個別条件を登録")}</option>
          <option value="default">{t("共通の勤務制度へ戻す")}</option>
        </select>
      </Field>
      {mode === "individual" && (
        <>
          <p>
            {data.period.start} 〜 {data.period.end}
          </p>
          <Field label={t("合意済みの清算期間の契約時間（時間）")}>
            <input
              name="contractHours"
              type="number"
              min="0"
              max="160"
              step="any"
              defaultValue={(data.conditions?.contractSeconds ?? data.defaults.contractSeconds) / 3600}
              required
              disabled={form.busy}
            />
          </Field>
          <p className="field-help">
            {t(
              "休職日数から契約時間を自動按分しません。就業規則・労使協定・本人との合意で確認した時間を入力してください。この月度だけに適用します。",
            )}
          </p>
          <Field label={t("勤務条件の根拠・参照")}>
            <textarea
              name="reference"
              required
              maxLength={1000}
              defaultValue={data.conditions?.reference ?? ""}
              disabled={form.busy}
            />
          </Field>
          {segments.map((segment, index) => (
            <fieldset key={index} disabled={form.busy}>
              <legend>{t("勤務条件の期間 {{value1}}", { value1: index + 1 })}</legend>
              <div className="form-grid">
                <Field label={t("開始日")}>
                  <input
                    aria-label={t("期間{{value1}}の開始日", { value1: index + 1 })}
                    type="date"
                    min={data.period.start}
                    max={data.period.end}
                    required
                    value={segment.start}
                    onChange={(e) => update(index, { start: e.currentTarget.value })}
                  />
                </Field>
                <Field label={t("終了日")}>
                  <input
                    aria-label={t("期間{{value1}}の終了日", { value1: index + 1 })}
                    type="date"
                    min={data.period.start}
                    max={data.period.end}
                    required
                    value={segment.end}
                    onChange={(e) => update(index, { end: e.currentTarget.value })}
                  />
                </Field>
                <Field label={t("標準となる1日の時間（分）")}>
                  <input
                    aria-label={t("期間{{value1}}の標準時間（分）", { value1: index + 1 })}
                    type="number"
                    min="1"
                    max="1440"
                    step="1"
                    required
                    value={segment.standardDaySeconds / 60}
                    onChange={(e) => update(index, { standardDaySeconds: Number(e.currentTarget.value) * 60 })}
                  />
                </Field>
              </div>
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={segment.suspended}
                  onChange={(e) => update(index, { suspended: e.currentTarget.checked })}
                />
                {t("この期間は休職・休業（勤務予定を入れない）")}
              </label>
              {index > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSegments((rows) =>
                      rows
                        .filter((_, i) => i !== index)
                        .map((s, i) => (i === index - 1 ? Object.assign({}, s, { end: segment.end }) : s)),
                    )
                  }
                >
                  {t("この期間を前の期間へ統合")}
                </button>
              )}
            </fieldset>
          ))}
          <button
            type="button"
            disabled={form.busy || segments.length >= 31 || segments.at(-1)!.start >= segments.at(-1)!.end}
            onClick={() =>
              setSegments((rows) => {
                const last = rows.at(-1)!;
                return [...rows.slice(0, -1), { ...last, end: last.start }, { ...last, start: addDays(last.start, 1) }];
              })
            }
          >
            {t("勤務条件の期間を追加")}
          </button>
          <p className="field-help">
            {t(
              "清算期間全体を、重複・空白のない期間に分けてください。休職終了の翌日から勤務を再開し、時短ならその期間の標準時間を設定します。",
            )}
          </p>
        </>
      )}
      <Submit busy={form.busy}>{t("勤務条件を保存")}</Submit>
      <FormStatus form={form} />
    </form>
  );
}
