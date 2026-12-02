import { LIMITS } from "@kumibase/platform-domain";
import { useState } from "react";

import type { Workspace } from "../../../entities/workspace/index.ts";
import * as endpoints from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { choice, useForm, value } from "../../../shared/lib/forms/index.ts";
import { Field, FormStatus, Notice, PageTitle, Panel, Submit } from "../../../shared/ui/index.ts";
export function InvitationsPage({ workspace }: { workspace: Workspace }) {
  useTranslation();
  const [kind, setKind] = useState("employee"),
    [issued, setIssued] = useState<string | null>(null),
    [manualDelivery, setManualDelivery] = useState(false),
    [copied, setCopied] = useState(false),
    [copyFailed, setCopyFailed] = useState(false);
  const form = useForm(
    async (data) => {
      setIssued(null);
      setCopied(false);
      setCopyFailed(false);
      const result = await workspace.request(endpoints.invite, [
        {
          email: value(data, "email"),
          kind: choice(kind, "employee", "external"),
          roles: [kind === "external" ? "advisor" : choice(value(data, "role"), "member", "hr", "admin")],
          ...(kind === "employee" ? { employeeId: value(data, "employeeId") } : {}),
        },
        undefined,
      ]);
      setIssued(result.url);
      setManualDelivery(result.manualDelivery);
    },
    { message: t("招待を発行しました。") },
  );
  return (
    <>
      <PageTitle
        title={t("ユーザーの招待")}
        description={t("従業員をアカウントに紐付けて、自分の打刻と勤怠を利用できるようにします。")}
      />
      <Panel title={t("招待を発行")}>
        <form aria-label={t("ユーザー招待")} onSubmit={form.onSubmit}>
          <Field label={t("招待の種類")}>
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.currentTarget.value);
                setIssued(null);
                form.clear();
              }}
            >
              <option value="employee">{t("従業員・社内担当者")}</option>
              <option value="external">{t("外部の専門家")}</option>
            </select>
          </Field>
          <Field label={t("メールアドレス")}>
            <input type="email" name="email" required maxLength={LIMITS.email.max} autoComplete="off" />
          </Field>
          {kind === "employee" ? (
            <>
              <Field label={t("紐付ける従業員")}>
                <select name="employeeId" required defaultValue="">
                  <option value="">{t("従業員を選択")}</option>
                  {workspace.employees
                    .filter((e) => e.retireDate === null)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.employeeCode}　{e.name}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label={t("権限")}>
                <select name="role">
                  <option value="member">{t("従業員（自分の勤怠を閲覧・打刻）")}</option>
                  <option value="hr">{t("労務担当（全員の勤怠と台帳を管理）")}</option>
                  <option value="admin">{t("管理者（会社全体の設定を管理）")}</option>
                </select>
              </Field>
              <p className="field-help">
                {t("先に従業員台帳を登録してください。自分の雇用条件・勤怠の割り当ては別の担当者が設定します。")}
              </p>
            </>
          ) : (
            <Notice>
              {t("外部の専門家は全員の基本情報・勤怠を閲覧できます。個人情報の閲覧や設定変更はできません。")}
            </Notice>
          )}
          <Submit busy={form.busy}>{t("招待を発行する")}</Submit>
          <FormStatus form={form} />
        </form>
      </Panel>
      {issued && (
        <Panel
          title={t("招待のリンク")}
          description={
            manualDelivery
              ? t("このリンクを招待した本人に渡してください。メールによる配信は完了していません。")
              : t("招待メールを送信しました。届かない場合は、このリンクを招待した本人に渡してください。")
          }
        >
          <Field label={t("本人に渡すリンク")}>
            <input readOnly value={issued} onFocus={(e) => e.currentTarget.select()} />
          </Field>
          <button
            className="secondary"
            onClick={() => {
              setCopyFailed(false);
              if (!navigator.clipboard) {
                setCopyFailed(true);
                return;
              }
              void navigator.clipboard
                .writeText(issued)
                .then(() => setCopied(true))
                .catch(() => {
                  setCopied(false);
                  setCopyFailed(true);
                });
            }}
          >
            {t("リンクをコピー")}
          </button>
          {copied && <Notice tone="success">{t("コピーしました。")}</Notice>}
          {copyFailed && <Notice>{t("自動コピーできませんでした。上のリンクを選択してコピーしてください。")}</Notice>}
          <p className="field-help">{t("このリンクを知っている人が招待を受諾できます。共有先を確認してください。")}</p>
        </Panel>
      )}
    </>
  );
}
