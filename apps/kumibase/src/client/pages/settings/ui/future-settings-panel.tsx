import { useState } from "react";

import { scheduleFrom, ScheduleFields } from "../../../entities/work-schedule/index.ts";
import type { Workspace } from "../../../entities/workspace/index.ts";
import * as ep from "../../../shared/api/index.ts";
import type { WorkSystem } from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { today } from "../../../shared/lib/format/index.ts";
import { choice, useForm, value } from "../../../shared/lib/forms/index.ts";
import { Field, FormStatus, LoadState, Notice, Panel, Submit } from "../../../shared/ui/index.ts";
export function FutureSettingsPanel({ workspace: w, workplaceId }: { workspace: Workspace; workplaceId: string }) {
  useTranslation();
  const systems = useGet(w.request, ep.workSystems, [undefined]),
    settings = useGet(w.request, ep.workplaceSettings, [workplaceId, undefined]);
  const [kind, setKind] = useState("work_rule"),
    [systemId, setSystem] = useState(""),
    [employeeId, setEmployee] = useState(w.employees[0]?.id ?? "");
  const assignment = useGet(w.request, ep.assignment, employeeId ? [employeeId, undefined] : null);
  const selectedSystem = systems.data?.find((s) => s.id === (systemId || systems.data?.[0]?.id));
  const record =
    kind === "work_system"
      ? selectedSystem
      : kind === "work_rule"
        ? settings.data?.workRule
        : kind === "holiday_calendar"
          ? settings.data?.holidayCalendar
          : assignment.data;
  const dates = record?.entries.slice(1).filter((e) => e.effectiveFrom > today()) ?? [];
  const cancel = useForm(
    async (d) => {
      if (!record) return;
      await w.request(ep.cancelFutureSetting, [
        {
          kind: choice(kind, "work_system", "work_rule", "holiday_calendar", "attendance_assignment"),
          id: kind === "work_system" ? selectedSystem!.id : kind === "attendance_assignment" ? employeeId : workplaceId,
          effectiveFrom: value(d, "date"),
          expectedVersion: record.version,
          reason: value(d, "reason"),
        },
        undefined,
      ]);
      systems.reload();
      settings.reload();
      assignment.reload();
    },
    { message: t("原本と理由を残して未来版を取り消しました。") },
  );
  return (
    <Panel
      title={t("開始前の設定を訂正・取消し")}
      description={t(
        "就業規則・休日・勤怠割り当ての同日訂正は、それぞれの設定フォームで開始日と訂正理由を指定します。過去の適用値は変更できません。",
      )}
    >
      <LoadState {...systems} />
      <LoadState {...settings} />
      <Field label={t("訂正・取消しの設定種類")}>
        <select value={kind} onChange={(e) => setKind(e.currentTarget.value)}>
          <option value="work_rule">{t("就業規則")}</option>
          <option value="holiday_calendar">{t("休日カレンダー")}</option>
          <option value="work_system">{t("勤務制度")}</option>
          <option value="attendance_assignment">{t("勤怠割り当て")}</option>
        </select>
      </Field>
      {kind === "work_system" && (
        <Field label={t("訂正する勤務制度")}>
          <select value={selectedSystem?.id ?? ""} onChange={(e) => setSystem(e.currentTarget.value)}>
            {systems.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {kind === "attendance_assignment" && (
        <Field label={t("取り消す割り当ての従業員")}>
          <select value={employeeId} onChange={(e) => setEmployee(e.currentTarget.value)}>
            {w.employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.employeeCode}　{e.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      {dates.length > 0 ? (
        <form key={`${kind}:${record?.version}`} aria-label={t("未来設定取消し")} onSubmit={cancel.onSubmit}>
          <Field label={t("取り消す開始日")}>
            <select name="date">
              {dates.map((e) => (
                <option key={e.effectiveFrom} value={e.effectiveFrom}>
                  {e.effectiveFrom}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("取消しの理由")}>
            <input name="reason" required maxLength={1000} />
          </Field>
          <Submit busy={cancel.busy}>{t("未来版を取消し")}</Submit>
          <FormStatus form={cancel} />
        </form>
      ) : (
        <Notice>{t("取消しできる未来版はありません。最初の版を直す場合は同日訂正を使ってください。")}</Notice>
      )}
      {kind === "work_system" && selectedSystem && (
        <SystemRevision
          key={`${selectedSystem.id}:${selectedSystem.version}`}
          workspace={w}
          system={selectedSystem}
          refresh={systems.reload}
        />
      )}
    </Panel>
  );
}
function SystemRevision({
  workspace: w,
  system,
  refresh,
}: {
  workspace: Workspace;
  system: WorkSystem;
  refresh: () => void;
}) {
  useTranslation();
  const last = system.entries.at(-1)!;
  const form = useForm(
    async (d) => {
      await w.request(ep.setWorkSystem, [
        system.id,
        {
          name: system.name,
          effectiveFrom: value(d, "date"),
          expectedVersion: system.version,
          definition: { kind: "fixed", schedule: scheduleFrom(d), fixedWeekdays: null, flex: null },
          ...(value(d, "reason") ? { correctionReason: value(d, "reason") } : {}),
        },
        undefined,
      ]);
      refresh();
    },
    { message: t("勤務制度の未来版を保存しました。") },
  );
  if (last.kind !== "fixed" || last.fixedWeekdays)
    return (
      <Notice>
        {t("曜日別の所定時間を変えるときは、新しい勤務制度を作成して未来の割り当てで切り替えてください。")}
      </Notice>
    );
  return (
    <form aria-label={t("勤務制度未来版")} onSubmit={form.onSubmit}>
      <h3>{t("共通時刻の未来版を保存")}</h3>
      <Field label={t("勤務制度の適用開始日")}>
        <input name="date" type="date" required min={today()} defaultValue={last.effectiveFrom} />
      </Field>
      <ScheduleFields schedule={last.schedule} />
      <Field label={t("勤務制度の同日訂正理由")} help={t("別の開始日の版を追加するときは空欄にします。")}>
        <input name="reason" maxLength={1000} />
      </Field>
      <Submit busy={form.busy}>{t("勤務制度の未来版を保存")}</Submit>
      <FormStatus form={form} />
    </form>
  );
}
