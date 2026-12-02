import { t, useTranslation } from "../../../shared/i18n/index.ts";
import {
  duration,
  secondsTime,
  timeAmountPattern,
  timeSeconds,
  weekdayLabels,
} from "../../../shared/lib/format/index.ts";
import { checked, value } from "../../../shared/lib/forms/index.ts";
import { Field } from "../../../shared/ui/index.ts";

export function ScheduleFields({
  schedule,
  prefix = "",
}: {
  schedule?: { start: number; end: number; breakSeconds: number } | null | undefined;
  prefix?: string;
}) {
  useTranslation();
  return (
    <div className="form-grid">
      <Field label={t("始業時刻")}>
        <input
          name={`${prefix}start`}
          type="time"
          step="1"
          defaultValue={secondsTime(schedule?.start ?? 32400)}
          required
        />
      </Field>
      <Field label={t("終業時刻")}>
        <input name={`${prefix}end`} type="time" step="1" defaultValue={secondsTime(schedule?.end ?? 64800)} required />
      </Field>
      <label className="check-field">
        <input
          name={`${prefix}overnight`}
          type="checkbox"
          defaultChecked={Boolean(schedule && schedule.end >= 86400)}
        />
        {t("終業は翌日")}
      </label>
      <Field label={t("休憩時間")} help={t("時間:分:秒で入力してください。")}>
        <input
          name={`${prefix}break`}
          type="text"
          pattern={timeAmountPattern}
          placeholder="1:00:00"
          defaultValue={duration(schedule?.breakSeconds ?? 3600)}
          required
        />
      </Field>
    </div>
  );
}
export const scheduleFrom = (form: FormData, prefix = "") => ({
  start: timeSeconds(value(form, `${prefix}start`)),
  end: timeSeconds(value(form, `${prefix}end`)) + (checked(form, `${prefix}overnight`) ? 86400 : 0),
  breakSeconds: timeSeconds(value(form, `${prefix}break`)),
});
export function FixedWeekdayFields() {
  useTranslation();
  return (
    <div>
      {weekdayLabels("short").map((label, day) => (
        <details key={day} open={day > 0 && day < 6}>
          <summary>{t("{{value1}}曜日の勤務", { value1: label })}</summary>
          <label className="check-field">
            <input type="checkbox" name={`day${day}:holiday`} defaultChecked={day === 0 || day === 6} />
            {t("この曜日は所定勤務なし")}
          </label>
          <ScheduleFields prefix={`day${day}:`} />
        </details>
      ))}
    </div>
  );
}
export function Weekdays({ values }: { values: readonly number[] }) {
  useTranslation();
  return (
    <fieldset className="weekday-field">
      <legend>{t("所定休日")}</legend>
      <div>
        {weekdayLabels("short").map((day, i) => (
          <label key={day}>
            <input name="weekdays" type="checkbox" value={i} defaultChecked={values.includes(i)} />
            <span>{day}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
export function WeekdaySelect({
  name,
  initial = 0,
  disabled = false,
  ...inputProps
}: {
  name: string;
  initial?: number;
  disabled?: boolean;
  id?: string;
  "aria-describedby"?: string;
}) {
  useTranslation();
  return (
    <select {...inputProps} name={name} defaultValue={initial} disabled={disabled}>
      {weekdayLabels("long").map((day, i) => (
        <option value={i} key={day}>
          {day}
        </option>
      ))}
    </select>
  );
}
