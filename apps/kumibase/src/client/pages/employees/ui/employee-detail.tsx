import { EmploymentType, Gender, LIMITS } from "@kumibase/platform-domain";
import { useState } from "react";

import type { Workspace } from "../../../entities/workspace/index.ts";
import * as endpoints from "../../../shared/api/index.ts";
import type {
  AttendanceContext,
  Employee,
  Employment,
  OrganizationData,
  Personnel,
  System,
} from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { tomorrow, today } from "../../../shared/lib/format/index.ts";
import { choice, optional, useForm, value } from "../../../shared/lib/forms/index.ts";
import { Field, FormStatus, LoadState, Notice, Panel, Submit } from "../../../shared/ui/index.ts";
import { AssignmentTab } from "./employee-assignment.tsx";

const employmentLabels = (): Record<string, string> => ({
  regular: t("正社員"),
  fixed_term: t("有期雇用"),
  part_time: t("パート・アルバイト"),
  other: t("その他"),
});
export function EmployeeDetail({
  workspace,
  employee,
  organization,
  systems,
}: {
  workspace: Workspace;
  employee: Employee;
  organization: OrganizationData | null;
  systems: System[];
}) {
  useTranslation();
  const [tab, setTab] = useState("basic"),
    context = useGet(workspace.request, endpoints.attendanceContext, [employee.id, undefined]),
    tabs = [
      ["basic", t("基本情報")],
      ["employment", t("雇用条件")],
      ["assignment", t("勤怠の割り当て")],
      ...(workspace.canManage ? [["personnel", t("個人情報")]] : []),
    ];
  return (
    <>
      <header className="employee-title">
        <span className="eyebrow">{employee.employeeCode}</span>
        <h2>{employee.name}</h2>
      </header>
      <nav className="tabs" aria-label={t("台帳の項目")}>
        {tabs.map(([key, label]) => (
          <button key={key} aria-current={tab === key ? "page" : undefined} onClick={() => setTab(key!)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === "basic" && <Basic workspace={workspace} employee={employee} />}
      <LoadState {...context} />
      {tab === "employment" && (
        <EmploymentTab
          workspace={workspace}
          employee={employee}
          organization={organization}
          context={context.data ?? null}
          refreshed={context.reload}
        />
      )}{" "}
      {tab === "assignment" && (
        <AssignmentTab
          workspace={workspace}
          employee={employee}
          context={context.data ?? null}
          systems={systems}
          refreshed={context.reload}
        />
      )}{" "}
      {tab === "personnel" &&
        workspace.canManage &&
        (organization?.personnelEnabled ? (
          <PersonnelTab workspace={workspace} employee={employee} />
        ) : (
          <Notice>
            {t("個人情報の保存・閲覧はまだ有効になっていません。サーバーの管理者に設定を依頼してください。")}
          </Notice>
        ))}
    </>
  );
}
function Basic({ workspace, employee }: { workspace: Workspace; employee: Employee }) {
  useTranslation();
  const retirement = useForm(
    async (data) => {
      await workspace.request(endpoints.saveEmployeeRetirement, [
        employee.id,
        {
          date: value(data, "retireDate"),
          reference: value(data, "retirementReference"),
          expectedVersion: employee.version,
        },
        undefined,
      ]);
      workspace.reloadEmployees();
    },
    { message: t("退職日を記録しました。") },
  );
  const form = useForm(async (data) => {
    await workspace.request(endpoints.renameEmployee, [
      employee.id,
      {
        name: value(data, "name"),
        nameKana: optional(data, "nameKana"),
        expectedVersion: employee.version,
      },
      undefined,
    ]);
    workspace.reloadEmployees();
  });
  return (
    <Panel title={t("基本情報")}>
      <dl className="data-list">
        <div>
          <dt>{t("社員番号")}</dt>
          <dd>{employee.employeeCode}</dd>
        </div>
        <div>
          <dt>{t("入社日")}</dt>
          <dd>{employee.hireDate}</dd>
        </div>
        <div>
          <dt>{t("退職日")}</dt>
          <dd>{employee.retireDate ?? t("在籍中")}</dd>
        </div>
      </dl>
      {workspace.canManage ? (
        <form key={employee.version} aria-label={t("基本情報編集")} onSubmit={form.onSubmit}>
          <Field label={t("氏名")}>
            <input name="name" defaultValue={employee.name} required maxLength={LIMITS.personName.max} />
          </Field>
          <Field label={t("氏名（カナ）")}>
            <input name="nameKana" defaultValue={employee.nameKana ?? ""} maxLength={LIMITS.personNameKana.max} />
          </Field>
          <Submit busy={form.busy} />
          <FormStatus form={form} />
        </form>
      ) : (
        <dl className="data-list">
          <div>
            <dt>{t("氏名")}</dt>
            <dd>{employee.name}</dd>
          </div>
          <div>
            <dt>{t("氏名（カナ）")}</dt>
            <dd>{employee.nameKana ?? t("未登録")}</dd>
          </div>
        </dl>
      )}
      {workspace.canManage && workspace.membership.employeeId !== employee.id && (
        <details>
          <summary>{t("退職日を登録・訂正")}</summary>
          <form key={employee.version} aria-label={t("退職日設定")} onSubmit={retirement.onSubmit}>
            <p className="field-help">
              {t(
                "本人の意思・手続と適用日を確認します。退職後の打刻や年休予約が残る場合は保存できません。確定済みの月に影響する変更は先に解除してください。",
              )}
            </p>
            <Field label={t("退職日")}>
              <input
                name="retireDate"
                type="date"
                required
                min={employee.hireDate}
                defaultValue={employee.retireDate ?? ""}
              />
            </Field>
            <Field label={t("退職の申出・適用日の確認資料")}>
              <input name="retirementReference" required maxLength={1000} />
            </Field>
            <Submit busy={retirement.busy}>{t("退職日を保存")}</Submit>
            <FormStatus form={retirement} />
          </form>
        </details>
      )}
    </Panel>
  );
}
function EmploymentTab({
  workspace,
  employee,
  organization,
  context,
  refreshed,
}: {
  workspace: Workspace;
  employee: Employee;
  organization: OrganizationData | null;
  context: AttendanceContext | null;
  refreshed: () => void;
}) {
  useTranslation();
  const resource = useGet(workspace.request, endpoints.employment, [employee.id, undefined]);
  return (
    <>
      <LoadState {...resource} />
      {resource.loaded && !resource.error && (
        <EmploymentEditor
          workspace={workspace}
          employee={employee}
          organization={organization}
          context={context}
          record={resource.data ?? null}
          refresh={() => {
            resource.reload();
            refreshed();
          }}
        />
      )}
    </>
  );
}
function EmploymentEditor({
  workspace,
  employee,
  organization,
  context,
  record,
  refresh,
}: {
  workspace: Workspace;
  employee: Employee;
  organization: OrganizationData | null;
  context: AttendanceContext | null;
  record: Employment;
  refresh: () => void;
}) {
  useTranslation();
  const last = record?.entries.at(-1),
    workplaces = organization?.workplaces ?? context?.workplaces ?? [],
    departments = organization?.departments ?? context?.departments ?? [],
    isSelf = employee.id === workspace.membership.employeeId,
    zone = context?.workplaces.find((w) => w.id === last?.workplaceId)?.timeZone ?? "Asia/Tokyo";
  const form = useForm(async (data) => {
    await workspace.request(endpoints.setEmployment, [
      employee.id,
      {
        effectiveFrom: record ? value(data, "effectiveFrom") : employee.hireDate,
        workplaceId: value(data, "workplaceId"),
        departmentId: optional(data, "departmentId"),
        jobTitle: optional(data, "jobTitle"),
        employmentType: choice(value(data, "employmentType"), ...EmploymentType.VALUES),
        expectedVersion: record?.version ?? null,
      },
      undefined,
    ]);
    refresh();
  });
  return (
    <Panel title={t("雇用条件")} description={t("変更前の条件を残して、適用開始日から新しい版を追加します。")}>
      {workspace.canManage &&
        organization &&
        (workplaces.length ? (
          <>
            <form key={record?.version ?? 0} aria-label={t("雇用条件設定")} onSubmit={form.onSubmit}>
              <fieldset disabled={isSelf}>
                <div className="form-grid">
                  <Field label={t("適用開始日")}>
                    <input
                      name="effectiveFrom"
                      type="date"
                      defaultValue={record ? tomorrow(today(zone)) : employee.hireDate}
                      min={record ? tomorrow(today(zone)) : undefined}
                      readOnly={!record}
                      required
                    />
                  </Field>
                  <Field label={t("事業場")}>
                    <select name="workplaceId" defaultValue={last?.workplaceId ?? ""} required>
                      <option value="">{t("事業場を選択")}</option>
                      {workplaces.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t("部署")}>
                    <select name="departmentId" defaultValue={last?.departmentId ?? ""}>
                      <option value="">{t("指定なし")}</option>
                      {organization.departments
                        .filter((d) => d.closedAt === null)
                        .map((d) => (
                          <option value={d.id} key={d.id}>
                            {d.name}
                          </option>
                        ))}
                    </select>
                  </Field>
                  <Field label={t("職名")}>
                    <input name="jobTitle" maxLength={LIMITS.jobTitle.max} defaultValue={last?.jobTitle ?? ""} />
                  </Field>
                  <Field label={t("雇用形態")}>
                    <select name="employmentType" defaultValue={last?.employmentType ?? "regular"}>
                      {EmploymentType.VALUES.map((type) => (
                        <option value={type} key={type}>
                          {employmentLabels()[type]}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Submit busy={form.busy} />
              </fieldset>
              <FormStatus form={form} />
            </form>
            {isSelf && <Notice>{t("自分の雇用条件は、別の担当者に設定を依頼してください。")}</Notice>}
          </>
        ) : (
          <Notice>{t("先に設定画面で事業場を登録してください。")}</Notice>
        ))}
      {!record ? (
        <p className="muted">{t("雇用条件は未設定です。")}</p>
      ) : (
        <div className="history">
          <h3>{t("雇用条件の履歴")}</h3>
          {record.entries.toReversed().map((e) => (
            <article key={e.effectiveFrom}>
              <strong>{t("{{value1}}から", { value1: e.effectiveFrom })}</strong>
              <p>
                {workplaces.find((w) => w.id === e.workplaceId)?.name ?? t("登録済みの事業場")} ／{" "}
                {employmentLabels()[e.employmentType]}
                {e.departmentId ? ` ／ ${departments.find((d) => d.id === e.departmentId)?.name ?? t("部署あり")}` : ""}
                {e.jobTitle ? ` ／ ${e.jobTitle}` : ""}
              </p>
            </article>
          ))}
        </div>
      )}
    </Panel>
  );
}
function PersonnelTab({ workspace, employee }: { workspace: Workspace; employee: Employee }) {
  useTranslation();
  const resource = useGet(workspace.request, endpoints.personnel, [employee.id, undefined]);
  return (
    <>
      <LoadState {...resource} />
      {resource.loaded && !resource.error && (
        <PersonnelEditor
          workspace={workspace}
          employee={employee}
          record={resource.data ?? null}
          refresh={resource.reload}
        />
      )}
    </>
  );
}
function PersonnelEditor({
  workspace,
  employee,
  record,
  refresh,
}: {
  workspace: Workspace;
  employee: Employee;
  record: Personnel;
  refresh: () => void;
}) {
  useTranslation();
  const form = useForm(async (data) => {
    await workspace.request(endpoints.setPersonnel, [
      employee.id,
      {
        birthDate: optional(data, "birthDate"),
        gender: value(data, "gender") ? Gender.of(value(data, "gender")).value : null,
        address: optional(data, "address"),
        retireReason: optional(data, "retireReason"),
        statutoryDetails: {
          careerHistory: optional(data, "careerHistory"),
          workDescription: optional(data, "workDescription"),
          deathDate: optional(data, "deathDate"),
          deathCause: optional(data, "deathCause"),
        },
        expectedVersion: record?.version ?? null,
      },
      undefined,
    ]);
    refresh();
  });
  return (
    <Panel title={t("労働者名簿の個人情報")} description={t("管理者・労務担当だけが閲覧・編集できます。")}>
      {record?.anonymizedAt !== null && record?.anonymizedAt !== undefined && (
        <Notice>{t("この台帳は匿名化済みで、変更できません。")}</Notice>
      )}
      <form key={record?.version ?? 0} aria-label={t("個人情報編集")} onSubmit={form.onSubmit}>
        <fieldset disabled={record?.anonymizedAt !== null && record?.anonymizedAt !== undefined}>
          <div className="form-grid">
            <Field label={t("生年月日")}>
              <input name="birthDate" type="date" defaultValue={record?.birthDate ?? ""} />
            </Field>
            <Field label={t("性別")}>
              <select name="gender" defaultValue={record?.gender ?? ""}>
                <option value="">{t("未登録")}</option>
                {Gender.VALUES.map((g) => (
                  <option key={g} value={g}>
                    {g === "female" ? t("女性") : g === "male" ? t("男性") : t("指定なし")}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label={t("住所")}>
            <input
              name="address"
              maxLength={LIMITS.address.max}
              defaultValue={record?.address ?? ""}
              autoComplete="off"
            />
          </Field>
          <Field label={t("退職の事由")}>
            <input name="retireReason" maxLength={LIMITS.retireReason.max} defaultValue={record?.retireReason ?? ""} />
          </Field>
          <Field
            label={t("労働者名簿に記録する履歴")}
            help={t("所属・職位の変更履歴とは別に、名簿に必要な本人の履歴を確認して記入してください。")}
          >
            <textarea
              name="careerHistory"
              maxLength={2000}
              rows={3}
              defaultValue={record?.statutoryDetails?.careerHistory ?? ""}
              autoComplete="off"
            />
          </Field>
          <Field
            label={t("従事する業務の種類")}
            help={t("職位名ではなく実際の業務を記入します。常時30人未満の場合の省略は、帳簿出力時に人数を確認します。")}
          >
            <textarea
              name="workDescription"
              maxLength={2000}
              rows={2}
              defaultValue={record?.statutoryDetails?.workDescription ?? ""}
              autoComplete="off"
            />
          </Field>
          <details>
            <summary>{t("死亡による退職の記録")}</summary>
            <p className="field-help">{t("該当する場合だけ、確認した死亡日と原因の両方を記録してください。")}</p>
            <Field label={t("死亡年月日")}>
              <input
                name="deathDate"
                type="date"
                min={employee.hireDate}
                max={today()}
                defaultValue={record?.statutoryDetails?.deathDate ?? ""}
              />
            </Field>
            <Field label={t("死亡の原因")}>
              <textarea
                name="deathCause"
                maxLength={1000}
                rows={2}
                defaultValue={record?.statutoryDetails?.deathCause ?? ""}
                autoComplete="off"
              />
            </Field>
          </details>
          <Submit busy={form.busy} />
          <FormStatus form={form} />
        </fieldset>
      </form>
    </Panel>
  );
}
