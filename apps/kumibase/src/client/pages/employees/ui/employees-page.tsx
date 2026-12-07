import { LIMITS } from "@kumibase/platform-domain";
import { useState } from "react";

import type { Workspace } from "../../../entities/workspace/index.ts";
import * as endpoints from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { today } from "../../../shared/lib/format/index.ts";
import { optional, useForm, value } from "../../../shared/lib/forms/index.ts";
import { Empty, Field, FormStatus, LoadState, PageTitle, Panel, Submit } from "../../../shared/ui/index.ts";
import { EmployeeDetail } from "./employee-detail.tsx";

export function EmployeesPage({ workspace }: { workspace: Workspace }) {
  useTranslation();
  const [query, setQuery] = useState(""),
    [selected, setSelected] = useState<string | null>(null),
    [creating, setCreating] = useState(false),
    org = useGet(workspace.request, endpoints.organization, workspace.canManage ? [undefined] : null),
    systems = useGet(workspace.request, endpoints.workSystems, workspace.canManage ? [undefined] : null);
  const search = query.normalize("NFKC").toLowerCase(),
    filtered = workspace.employees.filter((e) =>
      `${e.employeeCode} ${e.name} ${e.nameKana ?? ""}`.normalize("NFKC").toLowerCase().includes(search),
    ),
    employee = workspace.employees.find((e) => e.id === selected);
  const form = useForm(
    async (data) => {
      await workspace.request(endpoints.registerEmployee, [
        {
          employeeCode: value(data, "employeeCode"),
          name: value(data, "name"),
          nameKana: optional(data, "nameKana"),
          hireDate: value(data, "hireDate"),
        },
        undefined,
      ]);
      workspace.reloadEmployees();
    },
    { reset: true, message: t("従業員を登録しました。一覧から選び、雇用条件と勤怠の割り当てを設定してください。") },
  );
  return (
    <>
      <PageTitle
        title={t("従業員台帳")}
        description={
          workspace.canViewAll
            ? t("従業員の基本情報・雇用条件・勤怠の割り当てを管理します。")
            : t("自分の基本情報と雇用条件を確認できます。")
        }
      >
        {workspace.canManage && (
          <button className="primary" onClick={() => setCreating((v) => !v)}>
            {creating ? t("登録フォームを閉じる") : t("＋ 従業員を登録")}
          </button>
        )}
      </PageTitle>
      {creating && (
        <Panel title={t("従業員を登録")}>
          <form aria-label={t("従業員登録")} onSubmit={form.onSubmit}>
            <div className="form-grid">
              <Field label={t("社員番号")}>
                <input name="employeeCode" required maxLength={LIMITS.employeeCode.max} pattern="[A-Za-z0-9._-]+" />
              </Field>
              <Field label={t("氏名")}>
                <input name="name" required maxLength={LIMITS.personName.max} />
              </Field>
              <Field label={t("氏名（カナ）")}>
                <input name="nameKana" maxLength={LIMITS.personNameKana.max} />
              </Field>
              <Field label={t("入社日")}>
                <input name="hireDate" type="date" required />
              </Field>
            </div>
            <Submit busy={form.busy}>{t("従業員を登録")}</Submit>
            <FormStatus form={form} />
          </form>
        </Panel>
      )}
      <div className="employee-layout">
        <section className="panel employee-list" aria-label={t("従業員一覧")}>
          <Field label={t("従業員を検索")}>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
              placeholder={t("氏名・カナ・社員番号")}
            />
          </Field>
          <p className="muted small">{t("{{value1}}名", { value1: filtered.length })}</p>
          <ul>
            {filtered.map((e) => (
              <li key={e.id}>
                <button
                  onClick={() => setSelected(e.id)}
                  className={selected === e.id ? "selected" : ""}
                  aria-pressed={selected === e.id}
                >
                  <span className="avatar" aria-hidden="true">
                    {e.name.slice(0, 1)}
                  </span>
                  <span>
                    <strong>{e.name}</strong>
                    <small>
                      {e.employeeCode}
                      {e.retireDate ? (e.retireDate < today() ? t(" ／ 退職済み") : t(" ／ 退職予定")) : ""}
                    </small>
                  </span>
                  <span aria-hidden="true">›</span>
                </button>
              </li>
            ))}
          </ul>
          {!filtered.length && <p className="muted">{t("該当する従業員はいません。")}</p>}
        </section>
        <section className="employee-detail">
          <LoadState {...org} />
          <LoadState {...systems} />
          {employee ? (
            <EmployeeDetail
              key={employee.id}
              workspace={workspace}
              employee={employee}
              organization={org.data ?? null}
              systems={systems.data ?? []}
            />
          ) : (
            <Empty
              title={workspace.employees.length ? t("従業員を選択してください") : t("従業員はまだ登録されていません")}
            >
              <p>
                {workspace.canManage
                  ? t("基本情報を登録し、事業場と勤務制度を割り当てます。")
                  : t("従業員との紐付けを労務担当に確認してください。")}
              </p>
            </Empty>
          )}
        </section>
      </div>
    </>
  );
}
