import type { FlexForecast } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { duration, weekdayLabels } from "../../../shared/lib/format/index.ts";

export type FlexCalendarDay = FlexForecast["days"][number];

export function FlexCalendar({
  forecast,
  busy,
  onSelect,
}: {
  forecast: FlexForecast;
  busy: boolean;
  onSelect: (date: string) => void;
}) {
  useTranslation();
  const clock = (seconds: number) => {
    if (seconds > 0 && seconds < 60) return t("1分未満");
    const full = duration(seconds);
    return full.slice(0, full.lastIndexOf(":"));
  };
  const leading = (new Date(`${forecast.period.start}T00:00:00Z`).getUTCDay() + 6) % 7;
  const weekdays = weekdayLabels();
  return (
    <section className="flex-calendar" aria-label={t("勤怠カレンダー")} aria-busy={busy}>
      <header className="flex-calendar-header">
        <h3>{t("勤怠カレンダー")}</h3>
        <p>
          {forecast.period.start} 〜 {forecast.period.end}
        </p>
      </header>
      <p>{t("日付を選んで実績や休暇を確認し、これからの勤務予定を変更できます。")}</p>
      <p className="flex-calendar-legend">{t("上段は実績、下段はこれからの予定です。年休は換算時間を表示します。")}</p>
      <table className="flex-calendar-table">
        <caption className="sr-only">{t("勤怠カレンダー")}</caption>
        <thead>
          <tr>
            {Array.from({ length: 7 }, (_, index) => (
              <th scope="col" key={index}>
                {weekdays[(index + 1) % 7]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: Math.ceil((leading + forecast.days.length) / 7) }, (_weekValue, week) => (
            <tr key={week}>
              {Array.from({ length: 7 }, (_columnValue, column) => {
                const day = forecast.days[week * 7 + column - leading];
                if (!day) return <td key={column} className="flex-calendar-empty" />;
                return (
                  <td key={column}>
                    <button
                      type="button"
                      className={`flex-calendar-day ${day.legalHoliday ? "is-legal-holiday" : day.scheduledHoliday ? "is-holiday" : ""} ${day.missingRecord ? "is-missing" : ""}`}
                      aria-disabled={busy}
                      aria-current={day.date === forecast.today ? "date" : undefined}
                      aria-haspopup="dialog"
                      onClick={() => {
                        if (!busy) onSelect(day.date);
                      }}
                    >
                      <span className="sr-only">{t("{{date}}の勤怠・予定を開く", { date: day.date })} </span>
                      <span className="flex-calendar-date">
                        <time dateTime={day.date}>
                          {Number(day.date.slice(8)) === 1 || day.date === forecast.period.start
                            ? `${Number(day.date.slice(5, 7))}/${Number(day.date.slice(8))}`
                            : Number(day.date.slice(8))}
                        </time>
                        {day.date === forecast.today && <span>{t("今日")}</span>}
                      </span>
                      <span className="flex-calendar-metric">
                        <span>{t("実績")}</span>
                        <b>{clock(day.recordedSeconds)}</b>
                      </span>
                      {day.date >= forecast.today && (
                        <span className="flex-calendar-metric is-plan">
                          <span>{t("予定")}</span>
                          <b>{clock(day.plannedSeconds)}</b>
                        </span>
                      )}
                      <span className="flex-calendar-badges">
                        {day.legalHoliday ? (
                          <span title={t("法定休日")}>
                            <span className="calendar-full-label">{t("法定休日")}</span>
                            <span className="calendar-short-label">{t("法定休日（カレンダー略記）")}</span>
                          </span>
                        ) : (
                          day.scheduledHoliday && (
                            <span title={t("所定休日")}>
                              <span className="calendar-full-label">{t("所定休日")}</span>
                              <span className="calendar-short-label">{t("所定休日（カレンダー略記）")}</span>
                            </span>
                          )
                        )}
                        {day.paidLeaveSeconds > 0 && (
                          <span>
                            <span className="calendar-full-label">{t("年休")}</span>
                            <span className="calendar-short-label">{t("年休（カレンダー略記）")}</span>{" "}
                            {clock(day.paidLeaveSeconds)}
                          </span>
                        )}
                        {(day.absent || day.suspended) && <span>{t("休業")}</span>}
                        {day.missingRecord && (
                          <span className="is-missing-label">
                            <span className="calendar-full-label">{t("未打刻")}</span>
                            <span className="calendar-short-label">{t("未打刻（カレンダー略記）")}</span>
                          </span>
                        )}
                      </span>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted flex-calendar-help">
        {t("カレンダーの時間は時:分です。秒単位の詳細は日付を開いて確認できます。")}{" "}
      </p>
      <p className="muted flex-calendar-help">
        {t("過去日は確認のみです。今日の予定は、これから追加で働く時間です。")}
      </p>
    </section>
  );
}
