import { useState } from "react";

import * as ep from "../api/generated/client.ts";
import { auditAction, auditField, auditSubject, auditValue } from "./audit-format.ts";
import { t, useTranslation, intlLocale } from "./i18n.ts";
import type { Workspace } from "./types.ts";
import { LoadState, PageTitle, Panel, useGet } from "./ui.tsx";

export function AuditPage({ workspace }: { workspace: Workspace }) {
  useTranslation();
  const [after, setAfter] = useState(0),
    records = useGet(workspace.request, ep.auditEvents, [{ after, limit: 50 }, undefined]);
  return (
    <>
      <PageTitle
        title={t("監査履歴")}
        description={t("変更した人・日時・対象・判断の根拠を確認できます。封印前の記録も表示します。")}
      />
      <Panel title={t("操作の記録")}>
        <LoadState {...records} />
        {records.data?.items.map((r) => (
          <article key={r.id} className="panel">
            <h3>{auditAction(r.action)}</h3>
            <p>
              {new Date(r.at * 1000).toLocaleString(intlLocale(), { timeZone: "Asia/Tokyo" })} ／{" "}
              {r.sealed ? t("封印済み") : t("封印待ち")}
            </p>
            <p>{t("実行者：{{value1}}", { value1: r.actorUserId ?? t("システム") })}</p>
            <p>{t("対象：{{value1}}", { value1: auditSubject(r.subject) })}</p>
            <dl>
              {Object.entries(r.data).map(([k, v]) => (
                <div key={k}>
                  <dt>{auditField(k)}</dt>
                  <dd>{auditValue(r.action, k, v)}</dd>
                </div>
              ))}
            </dl>
          </article>
        ))}
        {records.data?.items.length === 0 && <p>{t("操作の記録はありません。")}</p>}
        <button disabled={after === 0 || records.loading} onClick={() => setAfter(0)}>
          {t("先頭へ")}
        </button>
        {records.data?.next != null && (
          <button disabled={records.loading} onClick={() => setAfter(records.data!.next!)}>
            {t("次の50件")}
          </button>
        )}
      </Panel>
    </>
  );
}
