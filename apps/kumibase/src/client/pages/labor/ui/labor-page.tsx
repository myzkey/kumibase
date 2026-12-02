import { sha256Hex } from "@kumibase/platform-domain";
import { useState, useRef } from "react";

import type { Workspace } from "../../../entities/workspace/index.ts";
import * as ep from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation, intlLocale } from "../../../shared/i18n/index.ts";
import { choice, useForm, value } from "../../../shared/lib/forms/index.ts";
import { clearRequestReplayKey, requestReplayKey } from "../../../shared/lib/request-replay/index.ts";
import { Field, FormStatus, LoadState, Notice, PageTitle, Panel, Submit } from "../../../shared/ui/index.ts";
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export function LaborPage({ workspace: w }: { workspace: Workspace }) {
  useTranslation();
  const [employee, setEmployee] = useState(w.membership.employeeId ?? w.employees[0]?.id ?? "");
  return (
    <>
      <PageTitle
        title={t("労務文書と保存")}
        description={t("労働条件通知書の作成用ひな形・外部での交付・本人受領と、帳簿の保存・保全を記録します。")}
      />
      <Field label={t("文書の対象者")}>
        <select value={employee} onChange={(e) => setEmployee(e.currentTarget.value)}>
          {w.employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.employeeCode}　{e.name}
            </option>
          ))}
        </select>
      </Field>
      {employee && <Records key={employee} workspace={w} employee={employee} />}
    </>
  );
}
function Records({ workspace: w, employee }: { workspace: Workspace; employee: string }) {
  useTranslation();
  const [fileHash, setFileHash] = useState(""),
    [template, setTemplate] = useState<string | null>(null);
  const fileSequence = useRef(0),
    [fileError, setFileError] = useState(false);
  const fingerprint = async (file: File | undefined) => {
    const sequence = ++fileSequence.current;
    setFileHash("");
    setFileError(false);
    if (!file) return;
    try {
      const digest = await sha256Hex(await file.arrayBuffer());
      if (sequence === fileSequence.current) setFileHash(digest);
    } catch {
      if (sequence === fileSequence.current) setFileError(true);
    }
  };
  const documents = useGet(w.request, ep.laborDisclosures, [employee, undefined]);
  const retention = useGet(w.request, ep.employeeRetention, w.canManage ? [employee, undefined] : null);
  const scope = (kind: string) => `labor:${w.membership.tenantId}:${w.me.user.userId}:${employee}:${kind}`;
  const drafted = useForm(async (d) => {
    const result = await w.request(ep.laborNoticeTemplate, [
      employee,
      {
        fixedTerm: value(d, "fixedTerm") === "on" ? "true" : "false",
        partTime: value(d, "partTime") === "on" ? "true" : "false",
      },
      undefined,
    ]);
    setTemplate(result.text);
  });
  const delivery = useForm(
    async (d) => {
      const payload = {
        documentReference: value(d, "reference"),
        documentHash: fileHash,
        deliveredOn: value(d, "deliveredOn"),
        method: choice(value(d, "method"), "paper", "electronic"),
        electronicWishReference: value(d, "wish") || null,
        printable: value(d, "printable") === "on",
      };
      const name = scope("delivery");
      await w.request(ep.recordLaborDelivery, [
        employee,
        { ...payload, idempotencyKey: await requestReplayKey(name, payload) },
        undefined,
      ]);
      clearRequestReplayKey(name);
      documents.reload();
    },
    { message: t("実際の交付に関する記録を保存しました。") },
  );
  const acknowledgment = useForm(
    async (d) => {
      const payload = {
        deliveryId: value(d, "deliveryId"),
        receivedOn: value(d, "receivedOn"),
        kind: choice(value(d, "kind"), "employee_self", "paper_operator_report"),
        reference: value(d, "reference"),
      };
      const name = scope("receipt");
      await w.request(ep.acknowledgeLaborDelivery, [
        employee,
        { ...payload, idempotencyKey: await requestReplayKey(name, payload) },
        undefined,
      ]);
      clearRequestReplayKey(name);
      documents.reload();
    },
    { message: t("受領確認を記録しました。") },
  );
  const inventory = useForm(
    async (d) => {
      const payload = {
        entries: (["worker_register", "attendance", "requests", "leave"] as const).map((kind) => ({
          kind,
          lastEntry: value(d, `${kind}:last`) || null,
          paymentDue: value(d, `${kind}:payment`) || null,
          reference: value(d, "reference"),
        })),
      };
      const name = scope("inventory");
      await w.request(ep.recordRetentionInventory, [
        employee,
        { ...payload, idempotencyKey: await requestReplayKey(name, payload) },
        undefined,
      ]);
      clearRequestReplayKey(name);
      retention.reload();
    },
    { message: t("保存対象の棚卸し申告を記録しました。消去を許可する記録ではありません。") },
  );
  const hold = useForm(
    async (d) => {
      const payload = { reason: value(d, "reason"), reference: value(d, "reference") };
      const name = scope("hold");
      await w.request(ep.setEmployeeLegalHold, [
        employee,
        { ...payload, idempotencyKey: await requestReplayKey(name, payload) },
        undefined,
      ]);
      clearRequestReplayKey(name);
      retention.reload();
    },
    { message: t("保存保留を記録しました。") },
  );
  const release = useForm(
    async (d) => {
      const payload = { holdId: value(d, "holdId"), reason: value(d, "reason"), reference: value(d, "reference") };
      const name = scope("release");
      await w.request(ep.releaseEmployeeLegalHold, [
        employee,
        { ...payload, idempotencyKey: await requestReplayKey(name, payload) },
        undefined,
      ]);
      clearRequestReplayKey(name);
      retention.reload();
    },
    { message: t("理由と根拠を残して保存保留を解除しました。") },
  );
  const deliveries = documents.data?.filter((r) => r.data.kind === "delivery") ?? [];
  return (
    <>
      {w.canManage && (
        <Panel
          title={t("労働条件通知書を作成")}
          description={t(
            "ひな形へ個別条件を記入し、契約・就業規則と照合してから本人へ交付してください。ファイルの送付・電子交付への同意取得は会社の手順で行います。",
          )}
        >
          <form aria-label={t("通知書ひな形")} onSubmit={drafted.onSubmit}>
            <label className="check-field">
              <input name="fixedTerm" type="checkbox" />
              {t("有期契約")}
            </label>
            <label className="check-field">
              <input name="partTime" type="checkbox" />
              {t("短時間労働")}
            </label>
            <Submit busy={drafted.busy}>{t("作成用ひな形を表示")}</Submit>
            <FormStatus form={drafted} />
          </form>
          {template && (
            <Field label={t("記入用のひな形")}>
              <textarea rows={15} readOnly value={template} />
            </Field>
          )}
          <form aria-label={t("通知書交付記録")} onSubmit={delivery.onSubmit}>
            <Field
              label={t("交付したファイルの照合用選択")}
              help={t("ファイルは端末内で照合値を計算します。ファイル本体はサーバーへ送信しません。")}
            >
              <input
                type="file"
                required
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  void fingerprint(file);
                }}
              />
            </Field>
            {fileError && (
              <Notice tone="error">{t("ファイルの照合値を計算できませんでした。選択し直してください。")}</Notice>
            )}
            <Field label={t("交付文書の保管先・文書番号")}>
              <input name="reference" required maxLength={500} />
            </Field>
            <Field label={t("交付日")}>
              <input name="deliveredOn" type="date" required defaultValue={today()} />
            </Field>
            <Field label={t("交付方法")}>
              <select name="method">
                <option value="paper">{t("書面")}</option>
                <option value="electronic">{t("電子交付")}</option>
              </select>
            </Field>
            <Field label={t("電子交付を本人が希望した資料")}>
              <input name="wish" maxLength={500} />
            </Field>
            <label className="check-field">
              <input name="printable" type="checkbox" />
              {t("電子交付した形式は印刷できることを確認した")}
            </label>
            <Submit busy={delivery.busy || !fileHash}>{t("実際の交付を記録")}</Submit>
            <FormStatus form={delivery} />
          </form>
        </Panel>
      )}
      <Panel title={t("通知書の交付・受領")}>
        <LoadState {...documents} />
        {documents.data?.map((r) => (
          <p key={r.recordId}>
            {r.data.kind === "delivery"
              ? t("{{value1}} 交付：{{value2}}", { value1: r.data.deliveredOn, value2: r.data.documentReference })
              : r.data.kind === "receipt"
                ? t("{{value1}} 受領：{{value2}}", {
                    value1: r.data.receivedOn,
                    value2: r.data.acknowledgmentKind === "employee_self" ? t("本人確認") : t("書面受領の担当者申告"),
                  })
                : ""}
          </p>
        ))}
        {deliveries.length > 0 && (
          <form aria-label={t("通知書受領確認")} onSubmit={acknowledgment.onSubmit}>
            <Field label={t("受領した通知書")}>
              <select name="deliveryId">
                {deliveries.map((r) => (
                  <option key={r.recordId} value={r.recordId}>
                    {r.data.kind === "delivery" ? `${r.data.deliveredOn} ${r.data.documentReference}` : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("受領確認の区分")}>
              <select name="kind">
                {w.membership.employeeId === employee && (
                  <option value="employee_self">{t("本人として受領を確認")}</option>
                )}
                {w.canManage && <option value="paper_operator_report">{t("書面受領を担当者として申告")}</option>}
              </select>
            </Field>
            <Field label={t("受領日")}>
              <input name="receivedOn" type="date" required defaultValue={today()} />
            </Field>
            <Field label={t("受領を確認した根拠")}>
              <input name="reference" required maxLength={500} />
            </Field>
            <Submit busy={acknowledgment.busy}>{t("受領確認を記録")}</Submit>
            <FormStatus form={acknowledgment} />
          </form>
        )}
      </Panel>
      {w.canManage && (
        <Panel
          title={t("帳簿の保存と保全")}
          description={t(
            "担当者の棚卸しと保存保留を記録します。保存期限を過ぎても自動消去は行いません。訂正・支払・係争等の状況を再確認する必要があります。",
          )}
        >
          <LoadState {...retention} />
          {retention.data && (
            <>
              <p>{t("保存方針：{{value1}}年", { value1: retention.data.years })}</p>
              {retention.data.entries.map((e) => (
                <p key={e.kind}>
                  {t("{{value1}}：起算 {{value2}} ／ 保持期限後の日 {{value3}}", {
                    value1: {
                      worker_register: t("労働者名簿"),
                      attendance: t("勤怠記録"),
                      requests: t("申請・承認"),
                      leave: t("年休管理簿"),
                    }[e.kind],
                    value2: e.origin ?? t("退職日未確定"),
                    value3: e.erasableOn ?? t("未確定"),
                  })}
                </p>
              ))}
              {retention.data.activeHolds.map((h) => (
                <Notice key={h.recordId}>
                  {t("保存保留中：{{value1}}", { value1: h.data.kind === "hold" ? h.data.reason : t("保留") })}
                </Notice>
              ))}
              <details>
                <summary>
                  {t("棚卸し・保存保留の履歴（{{value1}}件）", { value1: retention.data.history.length })}
                </summary>
                {retention.data.history.map((r) => (
                  <p key={r.recordId}>
                    {new Date(r.recordedAt * 1000).toLocaleString(intlLocale(), { timeZone: "Asia/Tokyo" })} ／{" "}
                    {r.data.kind === "inventory"
                      ? t("棚卸し申告")
                      : r.data.kind === "hold"
                        ? t("保存保留：{{value1}}", { value1: r.data.reason })
                        : r.data.kind === "release"
                          ? t("保留解除：{{value1}}", { value1: r.data.reason })
                          : t("記録")}{" "}
                    ／ {r.recordedBy}
                  </p>
                ))}
              </details>
              <form aria-label={t("帳簿棚卸し")} onSubmit={inventory.onSubmit}>
                {(["attendance", "requests", "leave"] as const).map((kind) => (
                  <div className="form-grid" key={kind}>
                    <Field
                      label={t("{{value1}}の最終日", {
                        value1: {
                          attendance: t("勤怠記録"),
                          requests: t("申請・承認"),
                          leave: t("年休管理簿の対象期間"),
                        }[kind],
                      })}
                    >
                      <input name={`${kind}:last`} type="date" required />
                    </Field>
                    <Field label={t("関連する支払期日")}>
                      <input name={`${kind}:payment`} type="date" />
                    </Field>
                  </div>
                ))}
                <Field label={t("棚卸しした対象の資料")}>
                  <input name="reference" required maxLength={500} />
                </Field>
                <Submit busy={inventory.busy}>{t("棚卸しを申告")}</Submit>
                <FormStatus form={inventory} />
              </form>
              <form aria-label={t("保存保留")} onSubmit={hold.onSubmit}>
                <Field label={t("保存保留の理由")}>
                  <input name="reason" required maxLength={500} />
                </Field>
                <Field label={t("保存保留の根拠資料")}>
                  <input name="reference" required maxLength={500} />
                </Field>
                <Submit busy={hold.busy}>{t("保存を保留する")}</Submit>
                <FormStatus form={hold} />
              </form>
              {retention.data.activeHolds.length > 0 && (
                <form aria-label={t("保存保留解除")} onSubmit={release.onSubmit}>
                  <Field label={t("解除する保存保留")}>
                    <select name="holdId">
                      {retention.data.activeHolds.map((h) => (
                        <option key={h.recordId} value={h.recordId}>
                          {h.data.kind === "hold" ? h.data.reason : t("保留")}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t("解除する理由")}>
                    <input name="reason" required maxLength={500} />
                  </Field>
                  <Field label={t("解除を認める根拠資料")}>
                    <input name="reference" required maxLength={500} />
                  </Field>
                  <Submit busy={release.busy}>{t("保留解除を記録")}</Submit>
                  <FormStatus form={release} />
                </form>
              )}
            </>
          )}
        </Panel>
      )}
    </>
  );
}
