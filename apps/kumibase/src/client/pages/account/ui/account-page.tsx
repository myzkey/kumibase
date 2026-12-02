import { useEffect } from "react";

import { roleLabels } from "../../../entities/workspace/index.ts";
import type { Workspace } from "../../../entities/workspace/index.ts";
import { LanguageSelector } from "../../../features/change-language/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { Link } from "../../../shared/lib/navigation/index.ts";
import { PageTitle, Panel } from "../../../shared/ui/index.ts";

export function AccountPage({ workspace, returnTo }: { workspace: Workspace; returnTo: string }) {
  useTranslation();
  useEffect(() => {
    document.getElementById("main")?.focus();
  }, []);
  const { me, membership, employees } = workspace,
    name = employees.find((employee) => employee.id === membership.employeeId)?.name;
  return (
    <div className="account-page">
      <PageTitle title={t("マイページ")} description={t("アカウント情報の確認と表示言語の設定を行います。")}>
        <Link href={returnTo} className="button">
          {t("元の画面へ戻る")}
        </Link>
      </PageTitle>
      <Panel title={t("アカウント情報")}>
        <dl className="data-list">
          {name && (
            <div>
              <dt>{t("氏名")}</dt>
              <dd>{name}</dd>
            </div>
          )}
          <div>
            <dt>{t("メールアドレス")}</dt>
            <dd>{me.user.email}</dd>
          </div>
          <div>
            <dt>{t("会社")}</dt>
            <dd>{membership.tenantName}</dd>
          </div>
          <div>
            <dt>{t("権限")}</dt>
            <dd>{membership.roles.map((role) => roleLabels()[role] ?? role).join(" / ")}</dd>
          </div>
        </dl>
      </Panel>
      <Panel title={t("表示設定")} description={t("表示言語の設定はこのブラウザーに保存されます。")}>
        <LanguageSelector />
      </Panel>
    </div>
  );
}
