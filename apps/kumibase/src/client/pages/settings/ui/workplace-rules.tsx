import { periodOf } from "@kumibase/datetime";
import { useState } from "react";

import { Weekdays, WeekdaySelect } from "../../../entities/work-schedule/index.ts";
import type { Workspace } from "../../../entities/workspace/index.ts";
import * as endpoints from "../../../shared/api/index.ts";
import { messageOf } from "../../../shared/api/index.ts";
import type { Workplace, WorkplaceSettings } from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { dateLabel, nextPeriod, today, tomorrow, weekdayLabels } from "../../../shared/lib/format/index.ts";
import { choice, checked, number, useForm, value } from "../../../shared/lib/forms/index.ts";
import { Field, FormStatus, LoadState, Notice, Panel, Submit } from "../../../shared/ui/index.ts";

export function WorkplaceRules({ workspace, workplace }: { workspace: Workspace; workplace: Workplace }) {
  useTranslation();
  const settings = useGet(workspace.request, endpoints.workplaceSettings, [workplace.id, undefined]);
  return (
    <>
      <LoadState {...settings} />
      {settings.loaded && settings.data && (
        <>
          <div className="settings-grid">
            <RuleForm
              key={`rule:${workplace.id}`}
              workspace={workspace}
              workplace={workplace}
              settings={settings.data}
              refresh={settings.reload}
            />
            <CalendarForm
              key={`calendar:${workplace.id}`}
              workspace={workspace}
              workplace={workplace}
              settings={settings.data}
              refresh={settings.reload}
            />
          </div>
          {settings.data.workRule ? (
            <Overrides workspace={workspace} workplace={workplace} />
          ) : (
            <Notice>{t("個別の暦を追加するには、先に就業規則を設定してください。")}</Notice>
          )}
        </>
      )}
    </>
  );
}
function RuleForm({
  workspace,
  workplace,
  settings,
  refresh,
}: {
  workspace: Workspace;
  workplace: Workplace;
  settings: WorkplaceSettings;
  refresh: () => void;
}) {
  useTranslation();
  const record = settings.workRule,
    last = record?.entries.at(-1),
    [legal, setLegal] = useState<string>(last?.legalHoliday.kind ?? "weekday"),
    day = today(workplace.timeZone),
    form = useForm(async (data) => {
      await workspace.request(endpoints.setWorkRule, [
        workplace.id,
        {
          effectiveFrom: value(data, "effectiveFrom"),
          weekStart: last?.weekStart ?? number(data, "weekStart"),
          closingDay: last?.closingDay ?? number(data, "closingDay"),
          autoDeductBreak: false,
          legalHoliday: {
            kind: choice(legal, "weekday", "calendar"),
            day: legal === "weekday" ? number(data, "legalDay") : null,
          },
          expectedVersion: record?.version ?? null,
          ...(value(data, "correctionReason") ? { correctionReason: value(data, "correctionReason") } : {}),
        },
        undefined,
      ]);
      refresh();
    });
  return (
    <Panel
      title={t("就業規則")}
      description={
        record ? t("法定休日の定めは、未来の月度の初日から追記できます。") : t("初回は月度の初日から設定してください。")
      }
    >
      <form key={record?.version ?? 0} aria-label={t("就業規則設定")} onSubmit={form.onSubmit}>
        <Field label={t("適用開始日")}>
          <input
            type="date"
            name="effectiveFrom"
            defaultValue={last ? nextPeriod(day, last.closingDay) : `${day.slice(0, 7)}-01`}
            min={last ? tomorrow(day) : undefined}
            required
          />
        </Field>
        <div className="form-grid">
          <Field label={t("週の起算曜日")}>
            <WeekdaySelect name="weekStart" initial={last?.weekStart ?? 1} disabled={Boolean(record)} />
          </Field>
          <Field label={t("締め日")}>
            <select name="closingDay" defaultValue={last?.closingDay ?? 0} disabled={Boolean(record)}>
              <option value="0">{t("月末")}</option>
              {Array.from({ length: 28 }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {t("締め日の{{value1}}日", { value1: i + 1 })}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <label className="check-field">
          <input name="autoDeductBreak" type="checkbox" defaultChecked={false} disabled />
          {t("休憩は実際の開始・終了を記録する（自動控除は利用できません）")}
        </label>
        {record && (
          <p className="field-help">
            {t(
              "締め日・週の起算日は初回設定後に変更できません。自動控除が有効な旧設定は、適用開始日から無効にできます。",
            )}
          </p>
        )}
        <div className="form-grid">
          <Field label={t("法定休日の決め方")}>
            <select value={legal} onChange={(e) => setLegal(e.currentTarget.value)}>
              <option value="weekday">{t("曜日で指定")}</option>
              <option value="calendar" disabled>
                {t("個別の暦で指定（適用要件の確認機能を準備中）")}
              </option>
            </select>
          </Field>
          {legal === "weekday" && (
            <Field label={t("法定休日の曜日")}>
              <WeekdaySelect name="legalDay" initial={last?.legalHoliday.day ?? 0} />
            </Field>
          )}
        </div>
        {record && (
          <Field
            label={t("同じ開始日の未来版を訂正する理由")}
            help={t("新しい開始日の版を追加するときは空欄にします。訂正は保存前の値も履歴に残ります。")}
          >
            <input name="correctionReason" maxLength={1000} />
          </Field>
        )}
        <Submit busy={form.busy} />
        <FormStatus form={form} />
      </form>
    </Panel>
  );
}
function CalendarForm({
  workspace,
  workplace,
  settings,
  refresh,
}: {
  workspace: Workspace;
  workplace: Workplace;
  settings: WorkplaceSettings;
  refresh: () => void;
}) {
  useTranslation();
  const record = settings.holidayCalendar,
    last = record?.entries.at(-1),
    day = today(workplace.timeZone),
    form = useForm(async (data) => {
      await workspace.request(endpoints.setHolidayCalendar, [
        workplace.id,
        {
          effectiveFrom: value(data, "effectiveFrom"),
          weekdays: data.getAll("weekdays").map((v) => Number(v)),
          includeNationalHolidays: checked(data, "includeNationalHolidays"),
          expectedVersion: record?.version ?? null,
          ...(value(data, "correctionReason") ? { correctionReason: value(data, "correctionReason") } : {}),
        },
        undefined,
      ]);
      refresh();
    });
  return (
    <Panel title={t("休日カレンダー")} description={t("所定休日の曜日と祝日の扱いを設定します。")}>
      <form key={record?.version ?? 0} aria-label={t("休日カレンダー設定")} onSubmit={form.onSubmit}>
        <Field label={t("適用開始日")}>
          <input
            type="date"
            name="effectiveFrom"
            defaultValue={record ? tomorrow(day) : `${day.slice(0, 7)}-01`}
            min={record ? tomorrow(day) : undefined}
            required
          />
        </Field>
        <Weekdays values={last?.weekdays ?? [0, 6]} />
        <label className="check-field">
          <input
            type="checkbox"
            name="includeNationalHolidays"
            defaultChecked={last?.includeNationalHolidays ?? true}
          />
          {t("国民の祝日を休日にする")}
        </label>
        <p className="field-help">{t("保存済みの設定は残し、新しい適用開始日から追記します。")}</p>
        {record && (
          <Field
            label={t("同じ開始日の未来版を訂正する理由")}
            help={t("新しい開始日の版を追加するときは空欄にします。訂正は保存前の値も履歴に残ります。")}
          >
            <input name="correctionReason" maxLength={1000} />
          </Field>
        )}
        <Submit busy={form.busy} />
        <FormStatus form={form} />
      </form>
      {record && (
        <details className="history">
          <summary>{t("設定の履歴（{{value1}}件）", { value1: record.entries.length })}</summary>
          <ul>
            {record.entries.map((e) => (
              <li key={e.effectiveFrom}>
                {e.effectiveFrom}
                {t("から：")}
                {e.weekdays.map((d) => weekdayLabels("short")[d]).join("・") || t("曜日の休日なし")}
                {t(" ／ 祝日")}
                {e.includeNationalHolidays ? t("あり") : t("なし")}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Panel>
  );
}
type Override = { id: string; date: string; kind: string };
const kindLabel = (): Record<string, string> => ({
  holiday: t("所定休日"),
  workday: t("勤務日"),
  legal_holiday: t("法定休日"),
});
function Overrides({ workspace, workplace }: { workspace: Workspace; workplace: Workplace }) {
  useTranslation();
  const day = today(workplace.timeZone),
    [month, setMonth] = useState(day.slice(0, 7)),
    [busyId, setBusyId] = useState<string | null>(null),
    [error, setError] = useState<unknown>(null),
    range = month ? periodOf(Number(month.slice(0, 4)), Number(month.slice(5)), 0) : null,
    items = useGet(
      workspace.request,
      endpoints.calendarOverrides,
      range ? [workplace.id, { from: range.start, to: range.end }, undefined] : null,
    );
  const form = useForm(
    async (data) => {
      const r = await workspace.request(endpoints.createCalendarOverride, [
        workplace.id,
        {
          date: value(data, "date"),
          kind: choice(value(data, "kind"), "holiday", "workday", "legal_holiday"),
        },
        undefined,
      ]);
      setMonth(r.date.slice(0, 7));
      items.reload();
    },
    { message: t("個別の暦を追加しました。") },
  );
  const remove = async (o: Override) => {
    if (busyId) return;
    setBusyId(o.id);
    setError(null);
    try {
      await workspace.request(endpoints.removeCalendarOverride, [workplace.id, o.id, { date: o.date }, undefined]);
    } catch (e) {
      setError(e);
    } finally {
      setBusyId(null);
      items.reload();
    }
  };
  return (
    <Panel title={t("個別の暦")} description={t("振替休日・会社独自の休日など、未来の日を個別に指定できます。")}>
      <form aria-label={t("個別の暦を追加")} className="inline-form" onSubmit={form.onSubmit}>
        <Field label={t("対象日")}>
          <input name="date" type="date" min={tomorrow(day)} defaultValue={tomorrow(day)} required />
        </Field>
        <Field label={t("区分")}>
          <select name="kind">
            <option value="holiday">{t("所定休日")}</option>
            <option value="workday">{t("勤務日")}</option>
            <option value="legal_holiday">{t("法定休日")}</option>
          </select>
        </Field>
        <Submit busy={form.busy}>{t("個別の暦を追加")}</Submit>
      </form>
      <FormStatus form={form} />
      <div className="list-heading">
        <h3>{t("登録済みの指定")}</h3>
        <Field label={t("表示する月")}>
          <input type="month" value={month} onChange={(e) => setMonth(e.currentTarget.value)} />
        </Field>
      </div>
      <LoadState {...items} />
      {error !== null && <Notice tone="error">{messageOf(error)}</Notice>}
      <ul className="override-list">
        {items.data?.map((o) => (
          <li key={o.id}>
            <span>{dateLabel(o.date)}</span>
            <strong>{kindLabel()[o.kind] ?? t("個別指定")}</strong>
            <button
              className="text-button danger"
              type="button"
              disabled={Boolean(busyId) || o.date <= day}
              onClick={() => void remove(o)}
              aria-label={t("{{value1}}の個別指定を取り消す", { value1: dateLabel(o.date) })}
            >
              {t("取り消す")}
            </button>
          </li>
        ))}
      </ul>
      {items.loaded && !items.data?.length && <p className="muted">{t("この月の個別指定はありません。")}</p>}
    </Panel>
  );
}
