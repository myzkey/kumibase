import type { Workspace } from "../../../entities/workspace/index.ts";
import * as ep from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { choice, useForm, value } from "../../../shared/lib/forms/index.ts";
import { Field, FormStatus, LoadState, PageTitle, Panel, Submit } from "../../../shared/ui/index.ts";

export function MembersPage({ workspace }: { workspace: Workspace }) {
  useTranslation();
  return (
    <>
      <PageTitle
        title={t("利用者の権限")}
        description={t("修正前の記録と判断の履歴を残し、確認した内容を確定します。")}
      />
      {workspace.membership.roles.includes("admin") && <Members workspace={workspace} />}
    </>
  );
}
function Members({ workspace: w }: { workspace: Workspace }) {
  useTranslation();
  const list = useGet(w.request, ep.operationMembers, [undefined]);
  const form = useForm(
    async (d) => {
      const id = value(d, "id"),
        m = list.data?.find((v) => v.id === id);
      if (!m) return;
      const action = value(d, "action");
      await w.request(ep.changeOperationMember, [
        id,
        {
          expectedVersion: m.version,
          ...(action === "link"
            ? { employeeId: value(d, "employeeId") || null }
            : action === "suspend"
              ? { suspend: true }
              : action === "resume"
                ? { suspend: false }
                : { roles: [choice(value(d, "role"), "admin", "hr", "advisor", "member")] }),
        },
        undefined,
      ]);
      list.reload();
    },
    { message: t("所属を更新しました。停止・変更後は次の操作から反映されます。") },
  );
  return (
    <Panel
      title={t("会社へのアクセスを管理")}
      description={t(
        "退職・契約終了時は所属を停止してください。自分自身は、未紐付けの場合の初回の従業員設定ができます。権限変更や紐付けの差替えは別の管理者に依頼してください。",
      )}
    >
      <LoadState {...list} />
      <form onSubmit={form.onSubmit}>
        <Field label={t("対象の利用者")}>
          <select name="id" required>
            {list.data?.map((m) => (
              <option key={m.id} value={m.id}>
                {w.employees.find((e) => e.id === m.employeeId)?.name ?? t("外部・未紐付けの利用者")}　
                {m.userName ?? m.email ?? t("氏名未登録")}　{m.email ?? ""}　
                {m.suspendedAt ? t("停止中") : m.roles.join("・")}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("操作")}>
          <select name="action">
            <option value="link">{t("従業員の紐付け")}</option>
            <option value="roles">{t("権限を変更")}</option>
            <option value="suspend">{t("会社へのアクセスを停止")}</option>
            <option value="resume">{t("会社へのアクセスを再開")}</option>
          </select>
        </Field>
        <Field label={t("紐付ける従業員")}>
          <select name="employeeId">
            <option value="">{t("紐付けを解除（他の利用者のみ）")}</option>
            {w.employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.employeeCode}　{e.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("変更後の権限")}>
          <select name="role">
            <option value="member">{t("従業員")}</option>
            <option value="hr">{t("労務担当")}</option>
            <option value="advisor">{t("閲覧のみの専門家")}</option>
            <option value="admin">{t("管理者")}</option>
          </select>
        </Field>
        <Submit busy={form.busy}>{t("所属を更新")}</Submit>
        <FormStatus form={form} />
      </form>
    </Panel>
  );
}
