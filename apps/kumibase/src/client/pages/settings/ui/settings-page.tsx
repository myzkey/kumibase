import { ATTENDANCE_LIMITS, WorkDuration } from "@kumibase/attendance-domain";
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
import { Empty, Field, FormStatus, LoadState, PageTitle, Panel, Submit } from "../../../shared/ui/index.ts";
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
  const [kind, setKind] = useState("fixed"),
    [custom, setCustom] = useState(false),
    [weekdays, setWeekdays] = useState(false);
  const form = useForm(
    async (data) => {
      const contract = checked(data, "custom")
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
        setCustom(false);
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
            <option value="flex" disabled>
              {t("フレックスタイム制（運用要件を確認中）")}
            </option>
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
          <div className="form-grid">
            <Field label={t("清算期間（月）")}>
              <input
                type="number"
                name="months"
                required
                min="1"
                max={ATTENDANCE_LIMITS.flexSettlementMonths.max}
                defaultValue="1"
              />
            </Field>
            <Field label={t("法定総枠の決め方")}>
              <select name="frameBasis">
                <option value="statutory">{t("週の法定労働時間と暦日数から計算")}</option>
                <option value="scheduled_days">{t("所定労働日数から計算（協定あり）")}</option>
              </select>
            </Field>
          </div>
          <label className="check-field">
            <input
              type="checkbox"
              name="custom"
              checked={custom}
              onChange={(e) => setCustom(e.currentTarget.checked)}
            />
            {t("清算期間全体の所定総労働時間を指定する")}
          </label>
          {custom && (
            <div className="form-grid">
              <Field label={t("所定総労働時間（時間）")}>
                <input
                  name="hours"
                  type="number"
                  min="0"
                  max={WorkDuration.MAX / 3600}
                  step="1"
                  defaultValue="160"
                  required
                />
              </Field>
              <Field label={t("分")}>
                <input name="minutes" type="number" min="0" max="59" defaultValue="0" required />
              </Field>
              <Field label={t("秒")}>
                <input name="seconds" type="number" min="0" max="59" defaultValue="0" required />
              </Field>
            </div>
          )}
          <p className="field-help">
            {t("労使協定の定めに合わせて選択してください。指定しない場合は法定の総枠を使います。")}
          </p>
        </>
      )}
      <Submit busy={form.busy}>{t("勤務制度を作成")}</Submit>
      <FormStatus form={form} />
    </form>
  );
}
