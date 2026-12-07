import { ATTENDANCE_LIMITS } from "@kumibase/attendance-domain";
import { LIMITS } from "@kumibase/platform-domain";
import { useState } from "react";

import { scheduleFrom, ScheduleFields, FixedWeekdayFields } from "../../../entities/work-schedule/index.ts";
import type { Workspace } from "../../../entities/workspace/index.ts";
import * as endpoints from "../../../shared/api/index.ts";
import type { OrganizationData } from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { duration, today } from "../../../shared/lib/format/index.ts";
import { choice, checked, number, optional, useForm, value } from "../../../shared/lib/forms/index.ts";
import { Empty, Field, FormStatus, LoadState, Notice, PageTitle, Panel, Submit } from "../../../shared/ui/index.ts";
import { AgreementSettingsPanel } from "../../../widgets/agreement-settings/index.ts";
import { FutureSettingsPanel } from "./future-settings-panel.tsx";
import { SupportedScopePanel } from "./supported-scope-panel.tsx";
import { WorkplaceRules } from "./workplace-rules.tsx";

export function SettingsPage({ workspace }: { workspace: Workspace }) {
  useTranslation();
  const organization = useGet(workspace.request, endpoints.organization, [undefined]),
    systems = useGet(workspace.request, endpoints.workSystems, [undefined]),
    [selected, setSelected] = useState("");
  const org = organization.data,
    w = org?.workplaces.find((item) => item.id === selected) ?? org?.workplaces[0];
  return (
    <>
      <PageTitle title={t("設定")} description={t("事業場と勤務制度を用意し、従業員の勤怠につなげます。")} />
      <LoadState {...organization} />
      <LoadState {...systems} />
      {org && (
        <>
          <ol className="setup-steps">
            <li className={org.workplaces.length ? "done" : ""}>
              <b>01</b>
              {t("事業場を登録")}
            </li>
            <li className={systems.data?.length ? "done" : ""}>
              <b>02</b>
              {t("勤務制度を作成")}
            </li>
            <li className={w ? "current" : ""}>
              <b>03</b>
              {t("就業規則・休日を設定")}
            </li>
            <li>
              <b>04</b>
              {t("従業員へ割り当て")}
            </li>
          </ol>
          <div className="settings-grid">
            <Panel title={t("事業場を登録")} description={t("就業規則・締め・休日は事業場ごとに管理します。")}>
              <div className="item-list">
                {org.workplaces.map((item) => (
                  <div key={item.id}>
                    <strong>{item.name}</strong>
                    <span>
                      {item.timeZone}
                      {item.specialMeasure ? t(" ／ 特例措置あり") : ""}
                    </span>
                  </div>
                ))}
              </div>
              <WorkplaceForm workspace={workspace} refresh={organization.reload} created={setSelected} />
            </Panel>
            <Panel title={t("部署を登録")}>
              <div className="item-list">
                {org.departments.map((d) => (
                  <div key={d.id}>
                    <strong>{d.name}</strong>
                    <span>
                      {d.parentId
                        ? t("親部署：{{value1}}", {
                            value1:
                              org.departments.find((parent) => parent.id === d.parentId)?.name ?? t("登録済み部署"),
                          })
                        : t("最上位の部署")}
                      {d.closedAt !== null ? t(" ／ 廃止済み") : ""}
                    </span>
                  </div>
                ))}
              </div>
              <DepartmentForm workspace={workspace} organization={org} refresh={organization.reload} />
            </Panel>
          </div>
          {w && <SupportedScopePanel key={w.id} workspace={workspace} workplaceId={w.id} />}
          {w && <FutureSettingsPanel key={`future:${w.id}`} workspace={workspace} workplaceId={w.id} />}
          <Panel title={t("勤務制度")} description={t("作成した制度を、従業員台帳から割り当てます。")}>
            <div className="item-list">
              {systems.data?.map((s) => {
                const d = s.entries.at(-1)!;
                return (
                  <div key={s.id}>
                    <strong>{s.name}</strong>
                    <span>
                      {t("{{value1}} ／ {{value2}}から{{value3}}", {
                        value1:
                          d.kind === "fixed"
                            ? t("固定時間制")
                            : d.kind === "flex"
                              ? t("フレックス・{{value1}}か月清算", { value1: d.flex?.settlementMonths ?? "—" })
                              : t("1か月単位の変形労働時間制"),
                        value2: d.effectiveFrom,
                        value3: d.schedule
                          ? t(" ／ 所定 {{value1}}", {
                              value1: duration(d.schedule.end - d.schedule.start - d.schedule.breakSeconds),
                            })
                          : "",
                      })}
                    </span>
                  </div>
                );
              })}
            </div>
            <SystemForm workspace={workspace} refresh={systems.reload} />
          </Panel>
          <section className="workplace-settings">
            <div className="section-title">
              <div>
                <h2>{t("事業場の就業規則と休日")}</h2>
                <p className="muted">{t("次に、登録した事業場の集計条件を設定します。")}</p>
              </div>
              {w && (
                <Field label={t("設定する事業場")}>
                  <select value={w.id} onChange={(e) => setSelected(e.currentTarget.value)}>
                    {org.workplaces.map((item) => (
                      <option value={item.id} key={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
            {w ? (
              <WorkplaceRules key={w.id} workspace={workspace} workplace={w} />
            ) : (
              <Empty title={t("先に事業場を登録してください")} />
            )}
          </section>
          {w && <AgreementSettingsPanel key={`agreement:${w.id}`} workspace={workspace} workplaceId={w.id} />}
        </>
      )}
    </>
  );
}
function WorkplaceForm({
  workspace,
  refresh,
  created,
}: {
  workspace: Workspace;
  refresh: () => void;
  created: (id: string) => void;
}) {
  useTranslation();
  const form = useForm(
    async (data) => {
      const w = await workspace.request(endpoints.createWorkplace, [
        {
          name: value(data, "name"),
          timeZone: value(data, "timeZone"),
          specialMeasure: checked(data, "specialMeasure"),
        },
        undefined,
      ]);
      created(w.id);
      refresh();
    },
    { reset: true, message: t("事業場を登録しました。下の就業規則と休日も設定してください。") },
  );
  return (
    <form aria-label={t("事業場登録")} onSubmit={form.onSubmit}>
      <Field label={t("事業場名")}>
        <input name="name" required maxLength={LIMITS.workplaceName.max} placeholder={t("例：本社")} />
      </Field>
      <Field label={t("タイムゾーン")}>
        <input name="timeZone" list="time-zones" defaultValue="Asia/Tokyo" required maxLength={LIMITS.timeZone.max} />
        <datalist id="time-zones">
          <option value="Asia/Tokyo" />
          <option value="UTC" />
        </datalist>
      </Field>
      <label className="check-field">
        <input name="specialMeasure" type="checkbox" disabled />
        {t("週44時間の特例措置（適用資格の記録機能を準備中）")}
      </label>
      <p className="field-help">{t("現在の運用対象は日本国内・週40時間です。")}</p>
      <Submit busy={form.busy}>{t("事業場を登録")}</Submit>
      <FormStatus form={form} />
    </form>
  );
}
function DepartmentForm({
  workspace,
  organization,
  refresh,
}: {
  workspace: Workspace;
  organization: OrganizationData;
  refresh: () => void;
}) {
  useTranslation();
  const form = useForm(
    async (data) => {
      await workspace.request(endpoints.createDepartment, [
        {
          name: value(data, "name"),
          parentId: optional(data, "parentId"),
        },
        undefined,
      ]);
      refresh();
    },
    { reset: true, message: t("部署を登録しました。") },
  );
  return (
    <form aria-label={t("部署登録")} onSubmit={form.onSubmit}>
      <Field label={t("部署名")}>
        <input name="name" required maxLength={LIMITS.departmentName.max} placeholder={t("例：開発部")} />
      </Field>
      <Field label={t("親部署")}>
        <select name="parentId">
          <option value="">{t("なし（最上位）")}</option>
          {organization.departments
            .filter((d) => d.closedAt === null)
            .map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
        </select>
      </Field>
      <Submit busy={form.busy}>{t("部署を登録")}</Submit>
      <FormStatus form={form} />
    </form>
  );
}
function SystemForm({ workspace, refresh }: { workspace: Workspace; refresh: () => void }) {
  useTranslation();
  const [months, setMonths] = useState(1);
  const [kind, setKind] = useState("fixed"),
    [weekdays, setWeekdays] = useState(false);
  const form = useForm(
    async (data) => {
      const contract =
        kind === "flex" || checked(data, "custom")
          ? number(data, "hours") * 3600 + number(data, "minutes") * 60 + number(data, "seconds")
          : null;
      await workspace.request(endpoints.createWorkSystem, [
        {
          name: value(data, "name"),
          effectiveFrom: value(data, "effectiveFrom"),
          definition: {
            kind: choice(kind, "fixed", "flex", "monthly_variable"),
            schedule: kind === "fixed" ? scheduleFrom(data) : null,
            fixedWeekdays:
              kind === "fixed" && checked(data, "customWeekdays")
                ? Array.from({ length: 7 }, (_, day) => ({
                    day,
                    schedule: checked(data, `day${day}:holiday`) ? null : scheduleFrom(data, `day${day}:`),
                  }))
                : null,
            flex:
              kind === "flex"
                ? {
                    settlementMonths: number(data, "months"),
                    frameBasis: choice(value(data, "frameBasis"), "statutory", "scheduled_days"),
                    contractSeconds: contract,
                    standardDaySeconds: number(data, "standardHours") * 3600 + number(data, "standardMinutes") * 60,
                    operationReview: {
                      agreementReference: value(data, "flexAgreement"),
                      rulesReference: value(data, "flexRules"),
                      autonomousStartEnd: true,
                      noCarry: true,
                      ...(value(data, "anchor") ? { settlementAnchorDate: value(data, "anchor") } : {}),
                      ...(value(data, "filedOn") ? { agreementFiledOn: value(data, "filedOn") } : {}),
                      ...(checked(data, "calendarProration") ? { partialPeriodMethod: "calendar_days" as const } : {}),
                    },
                  }
                : null,
          },
        },
        undefined,
      ]);
      refresh();
    },
    { reset: true, message: t("勤務制度を作成しました。従業員台帳で割り当ててください。") },
  );
  return (
    <form
      aria-label={t("勤務制度作成")}
      onSubmit={form.onSubmit}
      onReset={() => {
        setKind("fixed");
        setWeekdays(false);
      }}
    >
      <div className="form-grid">
        <Field label={t("制度名")}>
          <input
            name="name"
            required
            maxLength={ATTENDANCE_LIMITS.workSystemName.max}
            placeholder={t("例：本社 固定9時〜18時")}
          />
        </Field>
        <Field label={t("適用開始日")}>
          <input name="effectiveFrom" type="date" required defaultValue={`${today().slice(0, 7)}-01`} />
        </Field>
        <Field label={t("勤務制度の種類")}>
          <select value={kind} onChange={(e) => setKind(e.currentTarget.value)}>
            <option value="fixed">{t("固定時間制")}</option>
            <option value="flex">{t("フレックスタイム制")}</option>
            <option value="monthly_variable" disabled>
              {t("1か月単位の変形労働時間制（運用要件を確認中）")}
            </option>
          </select>
        </Field>
      </div>
      {kind === "fixed" && <ScheduleFields />}
      {kind === "fixed" && (
        <>
          <label className="check-field">
            <input
              type="checkbox"
              name="customWeekdays"
              checked={weekdays}
              onChange={(e) => setWeekdays(e.currentTarget.checked)}
            />
            {t("曜日によって所定時刻を変える")}
          </label>
          <p className="field-help">
            {t("曜日別でも日8時間・週40時間の固定時間制です。上の時刻は共通の基本パターンとして残ります。")}
          </p>
          {weekdays && <FixedWeekdayFields />}
        </>
      )}
      {kind === "monthly_variable" && (
        <p className="muted">{t("日ごとの勤務時間は、従業員台帳のシフトから期間開始前に設定します。")}</p>
      )}
      {kind === "flex" && (
        <>
          <Notice>
            {t(
              "1〜3か月の清算に対応します。契約時間・標準時間・清算の起算日を協定と照合してください。1か月を超える清算には労使協定の届出日が必要です。時間不足の翌清算期間への繰越は行いません。",
            )}
          </Notice>
          <Field label={t("清算期間の月数")}>
            <select name="months" value={months} onChange={(e) => setMonths(Number(e.currentTarget.value))}>
              {[1, 2, 3].map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
          </Field>
          {months > 1 && (
            <div className="form-grid">
              <Field
                label={t("清算期間の起算日")}
                help={t("給与月度の初日を指定します。入社日によって起算日をずらしません。")}
              >
                <input name="anchor" type="date" required />
              </Field>
              <Field label={t("フレックス労使協定の届出日")}>
                <input name="filedOn" type="date" required max={today()} />
              </Field>
            </div>
          )}
          <label className="check-field">
            <input name="calendarProration" type="checkbox" />
            {t(
              "途中入退社の契約時間を在籍暦日数で按分する会社規程を確認しました。未選択の場合は月ごとの個別条件を登録します。",
            )}
          </label>
          <input type="hidden" name="frameBasis" value="statutory" />
          <div className="form-grid">
            <Field label={t("清算期間の契約時間（時間）")}>
              <input
                key={months}
                name="hours"
                type="number"
                min="1"
                max={160 * months}
                step="1"
                defaultValue={160 * months}
                required
              />
            </Field>
            <Field label={t("契約時間の分")}>
              <input name="minutes" type="number" min="0" max="59" defaultValue="0" required />
            </Field>
            <Field label={t("契約時間の秒")}>
              <input name="seconds" type="number" min="0" max="59" defaultValue="0" required />
            </Field>
            <Field label={t("標準となる1日の時間（時間）")}>
              <input name="standardHours" type="number" min="1" max="24" defaultValue="8" required />
            </Field>
            <Field label={t("標準となる1日の時間（分）")}>
              <input name="standardMinutes" type="number" min="0" max="59" defaultValue="0" required />
            </Field>
          </div>
          <Field label={t("フレックス労使協定の名称・版・保存場所")}>
            <input name="flexAgreement" maxLength={1000} required />
          </Field>
          <Field label={t("始業・終業の自主決定を定めた就業規則の参照")}>
            <input name="flexRules" maxLength={1000} required />
          </Field>
          <label className="check-field">
            <input type="checkbox" required />
            {t(
              "対象者・清算期間・契約時間・標準時間を労使協定と照合し、始業・終業を本人が決定する定めを確認しました。",
            )}
          </label>
          <label className="check-field">
            <input type="checkbox" required />
            {t("不足時間の翌期間への繰越を使用せず、コアタイム等の会社規程は別途管理します。")}
          </label>
        </>
      )}
      <Submit busy={form.busy}>{t("勤務制度を作成")}</Submit>
      <FormStatus form={form} />
    </form>
  );
}
