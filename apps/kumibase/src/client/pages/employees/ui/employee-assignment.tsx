import { useState } from "react";

import { ScheduleFields, scheduleFrom } from "../../../entities/work-schedule/index.ts";
import type { Workspace } from "../../../entities/workspace/index.ts";
import * as endpoints from "../../../shared/api/index.ts";
import type { Assignment, AttendanceContext, Employee, Shift, System } from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { dateLabel, nextPeriod, secondsTime, shiftMonth, today } from "../../../shared/lib/format/index.ts";
import { choice, number, useForm, value } from "../../../shared/lib/forms/index.ts";
import { Field, FormStatus, LoadState, Notice, Panel, Submit } from "../../../shared/ui/index.ts";

export function AssignmentTab({
  workspace,
  employee,
  context,
  systems,
  refreshed,
}: {
  workspace: Workspace;
  employee: Employee;
  context: AttendanceContext | null;
  systems: System[];
  refreshed: () => void;
}) {
  useTranslation();
  const record = useGet(workspace.request, endpoints.assignment, [employee.id, undefined]);
  return (
    <>
      <LoadState {...record} />
      {record.loaded && !record.error && (
        <AssignmentEditor
          key={record.data?.version ?? 0}
          workspace={workspace}
          employee={employee}
          context={context}
          systems={systems}
          record={record.data ?? null}
          refresh={() => {
            record.reload();
            refreshed();
          }}
        />
      )}
    </>
  );
}
function AssignmentEditor({
  workspace,
  employee,
  context,
  systems,
  record,
  refresh,
}: {
  workspace: Workspace;
  employee: Employee;
  context: AttendanceContext | null;
  systems: System[];
  record: Assignment;
  refresh: () => void;
}) {
  useTranslation();
  const last = record?.entries.at(-1),
    w = context?.workplaces.find((item) => item.id === context.currentWorkplaceId) ?? context?.workplaces[0],
    min = nextPeriod(w?.today ?? today(), w?.closingDay ?? 0),
    [grant, setGrant] = useState<string>(last?.leaveGrantClass ?? "full"),
    method = "hire_date",
    [qualification, setQualification] = useState(
      last?.annualWorkdays != null && last.weeklyWorkdays === null ? "annual" : "weekly",
    ),
    [hourly, setHourly] = useState(Boolean(last?.hourlyLeaveAgreement)),
    self = workspace.membership.employeeId === employee.id;
  const form = useForm(async (data) => {
    await workspace.request(endpoints.setAssignment, [
      employee.id,
      {
        effectiveFrom: record ? value(data, "effectiveFrom") : employee.hireDate,
        workSystemId: value(data, "workSystemId"),
        leaveGrantClass: choice(grant, "full", "days4", "days3", "days2", "days1"),
        leaveGrantMethod: method,
        weeklyWorkdays:
          qualification === "annual"
            ? null
            : grant === "full"
              ? value(data, "weeklyWorkdays")
                ? number(data, "weeklyWorkdays")
                : null
              : Number(grant.slice(4)),
        annualWorkdays: qualification === "annual" ? number(data, "annualWorkdays") : null,
        weeklyContractSeconds: qualification === "annual" ? number(data, "weeklyHours") * 3600 : null,
        hourlyLeaveAgreement: hourly
          ? {
              reference: value(data, "hourlyReference"),
              yearStartMonthDay: value(data, "hourlyYearStart"),
              hoursPerDay: number(data, "hourlyHoursPerDay"),
              unitHours: number(data, "hourlyUnitHours"),
            }
          : null,
        expectedVersion: record?.version ?? null,
        ...(value(data, "correctionReason") ? { correctionReason: value(data, "correctionReason") } : {}),
      },
      undefined,
    ]);
    refresh();
  });
  return (
    <>
      <Panel
        title={t("勤怠の割り当て")}
        description={t("初回は入社日から設定します。変更は次の月度・清算期間の初日から適用できます。")}
      >
        {workspace.canManage &&
          (systems.length ? (
            <>
              <form aria-label={t("勤怠割り当て設定")} onSubmit={form.onSubmit}>
                <fieldset disabled={self}>
                  <div className="form-grid">
                    <Field label={t("適用開始日")}>
                      <input
                        name="effectiveFrom"
                        type="date"
                        required
                        readOnly={!record}
                        defaultValue={record ? min : employee.hireDate}
                        min={record ? min : undefined}
                      />
                    </Field>
                    <Field label={t("勤務制度")}>
                      <select name="workSystemId" defaultValue={last?.workSystemId ?? ""} required>
                        <option value="">{t("勤務制度を選択")}</option>
                        {systems.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={t("有給の付与区分")}>
                      <select value={grant} onChange={(e) => setGrant(e.currentTarget.value)}>
                        <option value="full">{t("通常付与")}</option>
                        {[4, 3, 2, 1].map((n) => (
                          <option value={`days${n}`} key={n}>
                            {t("比例付与（区分{{value1}}：週{{value2}}日相当）", { value1: n, value2: n })}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={t("所定日数の基準")}>
                      <select value={qualification} onChange={(e) => setQualification(e.currentTarget.value)}>
                        <option value="weekly">{t("週の所定日数")}</option>
                        <option value="annual">{t("年間の所定日数")}</option>
                      </select>
                    </Field>
                    {qualification === "annual" && (
                      <>
                        <Field label={t("年間所定労働日数")}>
                          <input
                            name="annualWorkdays"
                            type="number"
                            min="1"
                            max="366"
                            required
                            defaultValue={last?.annualWorkdays ?? 200}
                          />
                        </Field>
                        <Field
                          label={t("週所定労働時間（時間）")}
                          help={t("勤務条件で定めた時間を入力してください。30時間以上なら通常付与です。")}
                        >
                          <input
                            name="weeklyHours"
                            type="number"
                            min="0"
                            max="168"
                            step="0.25"
                            required
                            defaultValue={(last?.weeklyContractSeconds ?? 72000) / 3600}
                          />
                        </Field>
                      </>
                    )}
                    {grant === "full" && qualification === "weekly" && (
                      <Field label={t("週の所定労働日数")}>
                        <select name="weeklyWorkdays" defaultValue={last?.weeklyWorkdays ?? ""}>
                          <option value="">{t("未設定")}</option>
                          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                            <option key={n} value={n}>
                              {t("週{{value1}}日", { value1: n })}
                            </option>
                          ))}
                        </select>
                      </Field>
                    )}
                    <p className="field-help">
                      {t(
                        "週30時間以上は週の日数が少なくても通常付与です。年間日数の比例区分は48〜72日=1、73〜120日=2、121〜168日=3、169〜216日=4です。資格と異なる区分は保存時に確認されます。",
                      )}
                    </p>
                    <Field label={t("有給の付与基準")}>
                      <select value={method} disabled>
                        <option value="hire_date">{t("入社日を基準にする")}</option>
                        <option value="fixed_date" disabled>
                          {t("毎年の基準日を指定（対応準備中）")}
                        </option>
                      </select>
                    </Field>
                    <p className="field-help">
                      {t(
                        "現在は入社日基準の法定付与に対応しています。一斉付与・前倒し付与は義務期間の確認が必要なため設定できません。既存の履歴は下に表示します。",
                      )}
                    </p>
                    <label className="check-field">
                      <input type="checkbox" checked={hourly} onChange={(e) => setHourly(e.currentTarget.checked)} />
                      {t("時間単位年休の労使協定があり、適用対象となっている")}
                    </label>
                    {hourly && (
                      <>
                        <Field label={t("労使協定の名称・版・保存場所")}>
                          <input
                            name="hourlyReference"
                            maxLength={1000}
                            required
                            defaultValue={last?.hourlyLeaveAgreement?.reference ?? ""}
                          />
                        </Field>
                        <Field
                          label={t("時間年休の年の起算月日")}
                          help={t("労使協定で定めた月日を入力してください。付与日からは推測しません。")}
                        >
                          <input
                            name="hourlyYearStart"
                            placeholder="04-01"
                            pattern="[0-9]{2}-[0-9]{2}"
                            required
                            defaultValue={last?.hourlyLeaveAgreement?.yearStartMonthDay ?? ""}
                          />
                        </Field>
                        <Field
                          label={t("時間年休1日相当の時間数")}
                          help={t(
                            "所定の実労働時間の1時間未満を切り上げます。7時間30分なら8時間。曜日ごとに所定時間が異なる場合の平均換算は現在の対象外です。",
                          )}
                        >
                          <input
                            name="hourlyHoursPerDay"
                            type="number"
                            min="1"
                            max="24"
                            step="1"
                            required
                            defaultValue={last?.hourlyLeaveAgreement?.hoursPerDay ?? ""}
                          />
                        </Field>
                        <Field
                          label={t("時間年休の取得単位（時間）")}
                          help={t(
                            "協定が2時間単位なら2を指定します。1日の実際の所定時間を超える取得単位は設定できません。旧記録の単位が未確認の場合は、協定を確認して入力してください。",
                          )}
                        >
                          <input
                            name="hourlyUnitHours"
                            type="number"
                            min="1"
                            max="24"
                            step="1"
                            required
                            defaultValue={last?.hourlyLeaveAgreement?.unitHours ?? ""}
                          />
                        </Field>
                      </>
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
                </fieldset>
                <FormStatus form={form} />
              </form>
              {self && <Notice>{t("自分の勤怠の割り当ては、別の担当者に設定を依頼してください。")}</Notice>}
            </>
          ) : (
            <Notice>{t("先に設定画面で勤務制度を作成してください。")}</Notice>
          ))}
        {record ? (
          <div className="history">
            <h3>{t("割り当ての履歴")}</h3>
            {record.entries.toReversed().map((e) => (
              <article key={e.effectiveFrom}>
                <strong>{t("{{value1}}から", { value1: e.effectiveFrom })}</strong>
                <p>
                  {systems.find((s) => s.id === e.workSystemId)?.name ??
                    context?.systems.find((s) => s.id === e.workSystemId)?.name ??
                    t("登録済みの勤務制度")}{" "}
                  ／{" "}
                  {e.leaveGrantClass === "full"
                    ? t("通常付与")
                    : t("比例付与（週{{value1}}日）", { value1: e.leaveGrantClass.slice(4) })}{" "}
                  ／{" "}
                  {e.leaveGrantMethod === "hire_date"
                    ? t("入社日基準")
                    : t("基準日 {{value1}}", { value1: e.leaveGrantMethod.slice(11) })}
                  {e.hourlyLeaveAgreement
                    ? e.hourlyLeaveAgreement.unitHours === null
                      ? t(" ／ 時間年休の取得単位の確認が必要")
                      : t(" ／ 時間年休は{{value1}}時間単位（1日換算{{value2}}時間）", {
                          value1: e.hourlyLeaveAgreement.unitHours,
                          value2: e.hourlyLeaveAgreement.hoursPerDay,
                        })
                    : t(" ／ 時間年休未設定")}
                </p>
              </article>
            ))}
          </div>
        ) : (
          <p className="muted">{t("勤怠は未設定です。")}</p>
        )}
      </Panel>
      {record &&
        (systems.find((s) => s.id === last?.workSystemId)?.entries.at(-1)?.kind ??
          context?.systems.find((s) => s.id === last?.workSystemId)?.kind) === "monthly_variable" && (
          <ShiftPlanner workspace={workspace} employee={employee} minimum={min} />
        )}
    </>
  );
}
function ShiftPlanner({ workspace, employee, minimum }: { workspace: Workspace; employee: Employee; minimum: string }) {
  useTranslation();
  const [message, setMessage] = useState(false);
  const [date, setDate] = useState(minimum),
    month = date.slice(0, 7),
    from = `${month}-01`,
    to = new Date(`${shiftMonth(month, 1)}-01T00:00:00Z`);
  to.setUTCDate(0);
  const resource = useGet(workspace.request, endpoints.shifts, [
      employee.id,
      { from: from, to: to.toISOString().slice(0, 10) },
      undefined,
    ]),
    current = resource.data?.find((s) => s.date === date);
  return (
    <Panel
      title={t("1か月変形のシフト")}
      description={t(
        "変形期間の開始前に、各日の勤務時間または休日を設定します。固定・フレックスの制度では登録できません。",
      )}
    >
      <Field label={t("シフトの日付")}>
        <input
          type="date"
          required
          value={date}
          min={workspace.canManage ? minimum : undefined}
          max="9998-12-31"
          onChange={(e) => {
            if (e.currentTarget.value) {
              setDate(e.currentTarget.value);
              setMessage(false);
            }
          }}
        />
      </Field>
      <LoadState {...resource} />
      {message && <Notice tone="success">{t("シフトを保存しました。")}</Notice>}
      {resource.loaded && !resource.error && (
        <>
          {workspace.canManage && (
            <ShiftForm
              key={`${date}:${current?.id ?? "new"}`}
              workspace={workspace}
              employeeId={employee.id}
              date={date}
              current={current ?? null}
              refresh={() => {
                setMessage(true);
                resource.reload();
              }}
            />
          )}
          <div className="item-list">
            {resource.data?.map((s) => (
              <div key={s.id}>
                <strong>{dateLabel(s.date)}</strong>
                <span>
                  {s.schedule
                    ? t("{{value1}} 〜 {{value2}}{{value3}}（休憩 {{value4}}）", {
                        value1: secondsTime(s.schedule.start),
                        value2: s.schedule.end >= 86400 ? t("翌日 ") : "",
                        value3: secondsTime(s.schedule.end),
                        value4: secondsTime(s.schedule.breakSeconds),
                      })
                    : t("休日")}
                </span>
                {workspace.canManage && s.date >= minimum && (
                  <button type="button" className="text-button" onClick={() => setDate(s.date)}>
                    {t("この日を編集")}
                  </button>
                )}
              </div>
            ))}
          </div>
          {!resource.data?.length && <p className="muted">{t("この月のシフトは未登録です。")}</p>}
        </>
      )}
    </Panel>
  );
}
function ShiftForm({
  workspace,
  employeeId,
  date,
  current,
  refresh,
}: {
  workspace: Workspace;
  employeeId: string;
  date: string;
  current: Shift | null;
  refresh: () => void;
}) {
  useTranslation();
  const [holiday, setHoliday] = useState(current ? current.schedule === null : false),
    form = useForm(async (data) => {
      await workspace.request(endpoints.assignShift, [
        employeeId,
        {
          date,
          schedule: holiday ? null : scheduleFrom(data),
          replacesId: current?.id ?? null,
        },
        undefined,
      ]);
      refresh();
    });
  return (
    <form aria-label={t("シフト設定")} onSubmit={form.onSubmit}>
      <Field label={t("勤務・休日")}>
        <select value={holiday ? "holiday" : "work"} onChange={(e) => setHoliday(e.currentTarget.value === "holiday")}>
          <option value="work">{t("勤務日")}</option>
          <option value="holiday">{t("休日")}</option>
        </select>
      </Field>
      {!holiday && <ScheduleFields schedule={current?.schedule} />}
      <Submit busy={form.busy}>{current ? t("シフトを置き換える") : t("シフトを登録")}</Submit>
      <FormStatus form={form} />
    </form>
  );
}
