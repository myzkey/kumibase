import type { Workspace } from "../../../entities/workspace/index.ts";
import * as ep from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { useForm, value } from "../../../shared/lib/forms/index.ts";
import { clearRequestReplayKey, requestReplayKey } from "../../../shared/lib/request-replay/index.ts";
import { Field, FormStatus, LoadState, Notice, Panel, Submit } from "../../../shared/ui/index.ts";
const conditions = () => ({
  generalIndustry: t("医師・自動車運転・建設等の特別な規制が適用される対象者はいない"),
  ordinaryWorkers: t(
    "固定時間制または対応範囲内のフレックスで運用し、妊産婦・育児・介護の個別条件は登録する。管理監督者・裁量・みなし・高度プロ・年少者・農林水産等の適用除外の対象者はいない",
  ),
  noOtherEmployerHours: t("他社雇用・前職の労働時間の通算が必要な対象者はいないことを確認した"),
  weeklyHoliday: t("週40時間以内、毎週固定の暦日（0〜24時）の法定休日で運用する。交替制の継続24時間休日は採用しない"),
  hireDateLeave: t("年休は入社日を基準とする法定の付与方式で運用する"),
});
export function SupportedScopePanel({ workspace: w, workplaceId }: { workspace: Workspace; workplaceId: string }) {
  useTranslation();
  const state = useGet(w.request, ep.workplaceSupportedScope, [workplaceId, undefined]);
  const form = useForm(
    async (d) => {
      const payload = {
        conditions: {
          generalIndustry: value(d, "generalIndustry") === "on",
          ordinaryWorkers: value(d, "ordinaryWorkers") === "on",
          noOtherEmployerHours: value(d, "noOtherEmployerHours") === "on",
          weeklyHoliday: value(d, "weeklyHoliday") === "on",
          hireDateLeave: value(d, "hireDateLeave") === "on",
        },
        reference: value(d, "reference"),
        revoke: value(d, "action") === "revoke",
      };
      const scope = `scope:${w.membership.tenantId}:${workplaceId}:${w.me.user.userId}`;
      await w.request(ep.recordSupportedScope, [
        workplaceId,
        { ...payload, idempotencyKey: await requestReplayKey(scope, payload) },
        undefined,
      ]);
      clearRequestReplayKey(scope);
      state.reload();
    },
    { message: t("対応範囲の確認を記録しました。") },
  );
  return (
    <Panel
      title={t("この事業場の対応範囲を確認")}
      description={t(
        "労務担当者が実際の業種・契約・雇用状況を確認します。対象外の従業員がいる場合は、この事業場の自動締め・本人打刻を有効化できません。",
      )}
    >
      <LoadState {...state} />
      {state.data?.confirmed ? (
        <Notice tone="success">
          {t("確認済み：{{value1}}。対象者や制度が変わるときは確認を取り消し、適用を見直してください。", {
            value1: state.data.reference ?? "—",
          })}
        </Notice>
      ) : (
        <Notice>{t("未確認のため本人打刻と締めを停止しています。過去の記録の閲覧はできます。")}</Notice>
      )}
      <form aria-label={t("対応範囲確認")} onSubmit={form.onSubmit}>
        {Object.entries(conditions()).map(([key, label]) => (
          <label key={key} className="check-field">
            <input type="checkbox" name={key} />
            {label}
          </label>
        ))}
        <Field label={t("確認した規程・雇用状況の資料")}>
          <input name="reference" required maxLength={500} />
        </Field>
        <Field label={t("確認の操作")}>
          <select name="action">
            <option value="confirm">{t("すべての条件を確認した")}</option>
            <option value="revoke">{t("確認を取り消して打刻・締めを停止")}</option>
          </select>
        </Field>
        <Submit busy={form.busy}>{t("確認を記録")}</Submit>
        <FormStatus form={form} />
      </form>
    </Panel>
  );
}
