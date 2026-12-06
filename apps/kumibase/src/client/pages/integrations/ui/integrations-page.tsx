import {
  INTEGRATION_SCOPES,
  WEBHOOK_EVENTS,
  type IntegrationScope,
  type WebhookEvent,
} from "@kumibase/platform-domain";
import { useState } from "react";

import type { Workspace } from "../../../entities/workspace/index.ts";
import * as endpoints from "../../../shared/api/index.ts";
import { useGet, type WebhookEndpoint, type WebhookDelivery } from "../../../shared/api/index.ts";
import { currentLanguage, t, useTranslation } from "../../../shared/i18n/index.ts";
import { checked, useForm, value } from "../../../shared/lib/forms/index.ts";
import { Field, FormStatus, LoadState, Notice, PageTitle, Panel, Submit } from "../../../shared/ui/index.ts";

const scopes = (): Record<IntegrationScope, string> => ({
  "employees:read": t("従業員の基本情報を読む"),
  "attendance:read": t("勤怠と見込みを読む"),
  "forecast:simulate": t("保存しない試算を行う"),
});
const events = (): Record<WebhookEvent, string> => ({
  "employee.register": t("audit.action.employee.register"),
  "employee.rename": t("audit.action.employee.rename"),
  "employee.retire": t("audit.action.employee.retire"),
  "punch.record": t("audit.action.punch.record"),
  "punch.correct": t("audit.action.punch.correct"),
  "punch.void": t("audit.action.punch.void"),
  "request.submit": t("audit.action.request.submit"),
  "request.approve": t("audit.action.request.approve"),
  "request.reject": t("audit.action.request.reject"),
  "request.withdraw": t("audit.action.request.withdraw"),
  "closing.close": t("audit.action.closing.close"),
  "closing.reopen": t("audit.action.closing.reopen"),
});
const at = (seconds: number) => new Date(seconds * 1000).toLocaleString(currentLanguage());
const selected = (form: FormData, key: string) =>
  form.getAll(key).flatMap((entry) => (typeof entry === "string" ? [entry] : []));
export function IntegrationsPage({ workspace }: { workspace: Workspace }) {
  useTranslation();
  const settings = useGet(workspace.request, endpoints.integrationSettings, [undefined]);
  const [secret, setSecret] = useState<string | null>(null),
    [selectedId, setSelectedId] = useState<string | null>(null);
  const issue = useForm(
    async (form) => {
      const result = await workspace.request(endpoints.issueIntegrationToken, [
        {
          name: value(form, "name"),
          scopes: INTEGRATION_SCOPES.filter((scope) => selected(form, "scopes").includes(scope)),
          expiresAt: Math.floor(new Date(value(form, "expiresAt")).getTime() / 1000),
        },
        undefined,
      ]);
      setSecret(result.secret);
      settings.reload();
    },
    { reset: true },
  );
  const revoke = useForm(async (form) => {
    await workspace.request(endpoints.revokeIntegrationToken, [value(form, "id"), undefined]);
    setSecret(null);
    settings.reload();
  });
  if (!workspace.membership.roles.includes("admin"))
    return <Notice tone="error">{t("この操作の権限がありません。")}</Notice>;
  const data = settings.data;
  return (
    <>
      <PageTitle title={t("外部連携")} description={t("外部APIの操作範囲と、業務変更の通知先を管理します。")} />
      <LoadState {...settings} />
      {secret && (
        <Panel
          title={t("認証情報（この画面で一度だけ表示）")}
          description={t(
            "接続先の秘密情報として保存してください。画面を離れると再表示できません。会話やGitには貼り付けないでください。",
          )}
        >
          <Field label={t("発行した秘密情報")}>
            <textarea
              className="integration-secret"
              readOnly
              value={secret}
              autoComplete="off"
              spellCheck={false}
              onFocus={(event) => event.currentTarget.select()}
            />
          </Field>
          <button className="secondary" onClick={() => setSecret(null)}>
            {t("秘密情報を閉じる")}
          </button>
        </Panel>
      )}
      {data && (
        <>
          <Panel
            title={t("外部APIキーを発行")}
            description={t(
              "キーはこの会社と発行者に紐付きます。発行者が管理者でなくなると利用できません。1キーあたり毎分60回までです。",
            )}
          >
            <form onSubmit={issue.onSubmit}>
              <div className="form-grid">
                <Field label={t("連携名")}>
                  <input name="name" required maxLength={100} />
                </Field>
                <Field label={t("有効期限")}>
                  <input name="expiresAt" type="datetime-local" required />
                </Field>
              </div>
              <fieldset>
                <legend>{t("許可する操作")}</legend>
                <div className="integration-options">
                  {INTEGRATION_SCOPES.map((scope) => (
                    <label key={scope}>
                      <input type="checkbox" name="scopes" value={scope} />
                      {scopes()[scope]}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Submit busy={issue.busy}>{t("APIキーを発行")}</Submit>
              <FormStatus form={issue} />
            </form>
          </Panel>
          <Panel title={t("APIキーの一覧")}>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t("連携名")}</th>
                    <th>{t("許可する操作")}</th>
                    <th>{t("有効期限")}</th>
                    <th>{t("状態")}</th>
                    <th>{t("操作")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.tokens.map((token) => (
                    <tr key={token.id}>
                      <td>{token.name}</td>
                      <td>{token.scopes.map((scope) => scopes()[scope]).join(" / ")}</td>
                      <td>{at(token.expiresAt)}</td>
                      <td>
                        {token.revokedAt !== null
                          ? t("失効済み")
                          : token.expiresAt <= Date.now() / 1000
                            ? t("期限切れ")
                            : t("有効")}
                      </td>
                      <td>
                        {token.revokedAt === null && (
                          <form onSubmit={revoke.onSubmit}>
                            <input type="hidden" name="id" value={token.id} />
                            <button className="secondary" disabled={revoke.busy}>
                              {t("キーを失効")}
                            </button>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <FormStatus form={revoke} />
          </Panel>
          <Panel
            title={t("Webhook通知")}
            description={t(
              "打刻・申請・承認・月度確定など、保存済みの変更だけを通知します。保存しない試算は通知しません。",
            )}
          >
            {!data.webhooksEnabled && (
              <Notice>{t("Webhookを使うには、運用者が暗号鍵と許可ホストを設定してください。")}</Notice>
            )}
            <p>
              {t("送信を許可したホスト")}: {data.allowedHosts.join(", ") || t("未設定")}
            </p>
            <p>{t("変更後に順次配信します。失敗時は最大5回試行し、履歴から再送できます。")}</p>
            <p>
              {t(
                "設定の変更後、旧設定で待機中の配信は取消扱いになります。必要な通知は新しい設定を確認して再送してください。",
              )}
            </p>
            <WebhookEditor
              workspace={workspace}
              enabled={data.webhooksEnabled}
              saved={(newSecret) => {
                setSecret(newSecret);
                settings.reload();
              }}
            />
          </Panel>
          {data.webhooks.map((webhook) => (
            <Panel key={webhook.id} title={webhook.name}>
              <WebhookEditor
                key={webhook.version}
                workspace={workspace}
                enabled={data.webhooksEnabled}
                endpoint={webhook}
                saved={(newSecret) => {
                  if (newSecret) setSecret(newSecret);
                  settings.reload();
                }}
              />
              <button className="secondary" onClick={() => setSelectedId(webhook.id)}>
                {t("配信履歴を開く")}
              </button>
            </Panel>
          ))}
          {selectedId && (
            <DeliveryHistory
              key={selectedId}
              workspace={workspace}
              id={selectedId}
              endpointName={data.webhooks.find((webhook) => webhook.id === selectedId)?.name ?? ""}
            />
          )}
        </>
      )}
    </>
  );
}
function WebhookEditor({
  workspace,
  endpoint,
  enabled,
  saved,
}: {
  workspace: Workspace;
  endpoint?: WebhookEndpoint;
  enabled: boolean;
  saved: (secret: string | null) => void;
}) {
  const form = useForm(
    async (data) => {
      const input = {
        name: value(data, "name"),
        url: value(data, "url"),
        events: WEBHOOK_EVENTS.filter((event) => selected(data, "events").includes(event)),
        enabled: checked(data, "enabled"),
        expectedVersion: endpoint?.version ?? null,
        rotateSecret: checked(data, "rotate"),
      };
      const result = endpoint
        ? await workspace.request(endpoints.updateWebhook, [endpoint.id, input, undefined])
        : await workspace.request(endpoints.createWebhook, [input, undefined]);
      saved(result.secret);
    },
    { reset: !endpoint },
  );
  return (
    <form onSubmit={form.onSubmit}>
      <fieldset disabled={!enabled || form.busy}>
        <legend>{endpoint ? t("通知先の設定") : t("通知先を追加")}</legend>
        <div className="form-grid">
          <Field label={t("連携名")}>
            <input name="name" required maxLength={100} defaultValue={endpoint?.name ?? ""} />
          </Field>
          <Field label={t("通知先URL")}>
            <input
              name="url"
              type="url"
              required
              maxLength={2048}
              defaultValue={endpoint?.url ?? ""}
              placeholder="https://hooks.example.com/kumibase"
            />
          </Field>
        </div>
        <fieldset>
          <legend>{t("通知するイベント")}</legend>
          <div className="integration-options">
            {WEBHOOK_EVENTS.map((event) => (
              <label key={event}>
                <input
                  type="checkbox"
                  name="events"
                  value={event}
                  defaultChecked={endpoint?.events.includes(event) ?? false}
                />
                {events()[event]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="integration-controls">
          <label className="check">
            <input name="enabled" type="checkbox" defaultChecked={endpoint?.enabled ?? true} />
            {t("通知を有効にする")}
          </label>
          {endpoint && (
            <label className="check">
              <input name="rotate" type="checkbox" />
              {t("署名用の秘密情報を更新する")}
            </label>
          )}
          <Submit busy={form.busy}>{endpoint ? t("通知先を保存") : t("通知先を登録")}</Submit>
        </div>
      </fieldset>
      <FormStatus form={form} />
    </form>
  );
}
function DeliveryHistory({ workspace, id, endpointName }: { workspace: Workspace; id: string; endpointName: string }) {
  const [offset, setOffset] = useState(0),
    [eventId, setEventId] = useState<string | null>(null);
  const deliveries = useGet(workspace.request, endpoints.webhookDeliveries, [id, { offset }, undefined]);
  const attempts = useGet(workspace.request, endpoints.webhookAttempts, eventId ? [id, eventId, undefined] : null);
  const retry = useForm(async (form) => {
    await workspace.request(endpoints.retryWebhook, [id, value(form, "eventId"), undefined]);
    deliveries.reload();
    attempts.reload();
  });
  const label = (status: WebhookDelivery["status"]) =>
    ({
      pending: t("配信待ち"),
      inflight: t("配信中"),
      succeeded: t("配信成功"),
      failed: t("配信失敗"),
      cancelled: t("配信取消"),
    })[status];
  return (
    <Panel title={t("Webhook配信履歴")} description={endpointName}>
      <button
        className="secondary"
        onClick={() => {
          deliveries.reload();
          attempts.reload();
        }}
      >
        {t("履歴を更新")}
      </button>
      <LoadState {...deliveries} />
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>{t("通知するイベント")}</th>
              <th>{t("作成日時")}</th>
              <th>{t("状態")}</th>
              <th>{t("試行回数")}</th>
              <th>{t("HTTPステータス")}</th>
              <th>{t("操作")}</th>
            </tr>
          </thead>
          <tbody>
            {deliveries.data?.items.map((delivery) => (
              <tr key={delivery.eventId}>
                <td>{events()[delivery.eventType]}</td>
                <td>{at(delivery.createdAt)}</td>
                <td>{label(delivery.status)}</td>
                <td>{delivery.attempts}</td>
                <td>{delivery.lastStatus ?? "—"}</td>
                <td>
                  <button className="secondary" onClick={() => setEventId(delivery.eventId)}>
                    {t("試行履歴")}
                  </button>
                  <form onSubmit={retry.onSubmit}>
                    <input type="hidden" name="eventId" value={delivery.eventId} />
                    <button
                      className="secondary"
                      disabled={
                        retry.busy ||
                        (delivery.status === "inflight" && delivery.leaseUntil > Date.now() / 1000) ||
                        delivery.attempts >= 20
                      }
                    >
                      {t("再送を依頼")}
                    </button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <FormStatus form={retry} />
      <div className="actions">
        <button className="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>
          {t("前へ")}
        </button>
        <button
          className="secondary"
          disabled={deliveries.data?.nextOffset == null}
          onClick={() => setOffset(deliveries.data?.nextOffset ?? offset)}
        >
          {t("次へ")}
        </button>
      </div>
      {eventId && (
        <>
          <h3>{t("試行履歴")}</h3>
          <p className="integration-event-id">{eventId}</p>
          <LoadState {...attempts} />
          <ul>
            {attempts.data?.map((attempt) => (
              <li key={attempt.attempt}>
                {at(attempt.attemptedAt)} / {attempt.attempt} / {attempt.httpStatus ?? "—"} /{" "}
                {attempt.error === "in_progress"
                  ? t("配信中")
                  : attempt.error
                    ? t("配信を完了できませんでした。")
                    : t("配信成功")}
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}
