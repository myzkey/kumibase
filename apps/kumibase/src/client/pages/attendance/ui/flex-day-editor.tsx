import { useEffect, useRef } from "react";

import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { dateLabel, duration, timeAmountPattern, timeSeconds } from "../../../shared/lib/format/index.ts";
import { useForm, value } from "../../../shared/lib/forms/index.ts";
import { Field, Notice, Submit } from "../../../shared/ui/index.ts";
import type { FlexCalendarDay } from "./flex-calendar.tsx";

export function FlexDayEditor({
  day,
  today,
  onApply,
  close,
}: {
  day: FlexCalendarDay;
  today: string;
  onApply: (date: string, seconds: number) => void;
  close: () => void;
}) {
  useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    input.current?.focus();
  }, []);
  const form = useForm(async (data) => {
    onApply(day.date, timeSeconds(value(data, "seconds")));
    dialog.current?.close();
  });
  return (
    <dialog ref={dialog} className="day-dialog flex-day-editor" aria-labelledby="flex-day-title" onClose={close}>
      <header>
        <div>
          <p className="eyebrow">{t("勤怠・勤務予定")}</p>
          <h2 id="flex-day-title">{dateLabel(day.date)}</h2>
        </div>
        <button type="button" aria-label={t("勤務予定を閉じる")} onClick={() => dialog.current?.close()}>
          ×
        </button>
      </header>
      {day.scheduledHoliday && !day.legalHoliday && <p>{t("所定休日")}</p>}
      <dl className="data-list">
        <div>
          <dt>{t("実績")}</dt>
          <dd>{duration(day.recordedSeconds)}</dd>
        </div>
        <div>
          <dt>{t("年休換算時間")}</dt>
          <dd>{duration(day.paidLeaveSeconds)}</dd>
        </div>
        <div>
          <dt>{t("予定")}</dt>
          <dd>{duration(day.plannedSeconds)}</dd>
        </div>
      </dl>
      <p>{t("標準となる1日の時間：{{value1}}", { value1: duration(day.standardDaySeconds) })}</p>
      {day.missingRecord && <Notice>{t("未打刻の勤務日です。打刻・休暇・休業の記録を確認してください。")}</Notice>}
      {day.legalHoliday && (
        <Notice>{t("法定休日です。実績は表示しますが、時間外見込みの勤務予定は入力できません。")}</Notice>
      )}
      {(day.absent || day.suspended) && <Notice>{t("休業の日です。勤務予定は入力できません。")}</Notice>}
      {day.paidLeaveSeconds > 0 &&
        !day.editable &&
        day.date >= today &&
        !day.legalHoliday &&
        !day.absent &&
        !day.suspended && <Notice>{t("全日年休の日です。勤務予定は入力できません。")}</Notice>}
      {day.date < today && (
        <p>{t("過去日の実績はここでは変更できません。修正が必要な場合は訂正申請を利用してください。")}</p>
      )}
      {day.editable && (
        <form aria-label={t("勤務予定の編集")} onSubmit={form.onSubmit}>
          <Field label={t("これからの実労働予定（時間:分:秒）")}>
            <input
              ref={input}
              name="seconds"
              defaultValue={duration(day.plannedSeconds)}
              pattern={timeAmountPattern}
              required
              aria-describedby="flex-plan-help"
            />
          </Field>
          <p id="flex-plan-help" className="field-help">
            {t("休憩を除いた時間を入力してください。試算用の予定で、打刻や休暇の記録は変更しません。")}
          </p>
          {form.error && <Notice tone="error">{form.error}</Notice>}
          <Submit busy={form.busy}>{t("予定を反映して再計算")}</Submit>
        </form>
      )}
      <button type="button" className="secondary" onClick={() => dialog.current?.close()}>
        {t("閉じる")}
      </button>
    </dialog>
  );
}
