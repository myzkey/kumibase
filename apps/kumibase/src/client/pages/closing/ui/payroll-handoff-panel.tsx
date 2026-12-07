import { useState } from "react";

import type { Workspace } from "../../../entities/workspace/index.ts";
import * as ep from "../../../shared/api/index.ts";
import type { PayrollDiff200 } from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation } from "../../../shared/i18n/index.ts";
import { useForm, value } from "../../../shared/lib/forms/index.ts";
import { clearRequestReplayKey, requestReplayKey } from "../../../shared/lib/request-replay/index.ts";
import { Field, FormStatus, LoadState, Notice, Panel, Submit } from "../../../shared/ui/index.ts";

export function PayrollHandoffPanel({
  workspace: w,
  period,
  versions,
  exported,
}: {
  workspace: Workspace;
  period: { workplaceId: string; month: string };
  versions: number[];
  exported: { closingSeq: number; hash: string } | null;
}) {
  useTranslation();
  const [after, setAfter] = useState(0),
    [difference, setDifference] = useState<PayrollDiff200 | null>(null);
  const receipts = useGet(w.request, ep.payrollReceipts, [{ ...period, after, limit: 100 }, undefined]);
  const acknowledge = useForm(
    async (d) => {
      if (!exported) return;
      const payload = {
        ...period,
        closingSeq: exported.closingSeq,
        exportHash: exported.hash,
        destination: value(d, "destination"),
        externalReference: value(d, "reference"),
        receivedAt: Date.parse(value(d, "receivedAt") + "+09:00") / 1000,
      };
      const scope = `payroll:${w.membership.tenantId}:${w.me.user.userId}`;
      await w.request(ep.acknowledgePayroll, [
        { ...payload, idempotencyKey: await requestReplayKey(scope, payload) },
        undefined,
      ]);
      clearRequestReplayKey(scope);
      receipts.reload();
    },
    { message: t("指定した確定版の受領申告を記録しました。") },
  );
  const diff = useForm(async (d) => {
    setDifference(
      await w.request(ep.payrollDiff, [
        { ...period, fromClosingSeq: Number(value(d, "from")), toClosingSeq: Number(value(d, "to")) },
        undefined,
      ]),
    );
  });
  return (
    <Panel
      title={t("給与への引継ぎと訂正差分")}
      description={t(
        "給与側への取込みを確認した担当者が、確定版とファイルを指定して受領を申告します。給与ソフトからの自動受領通知ではありません。",
      )}
    >
      <LoadState {...receipts} />
      {receipts.data?.rows.map((r) => (
        <p key={r.receiptId}>
          {t("締め連番{{value1}} → {{value2}} ／ {{value3}} {{value4}}", {
            value1: r.closingSeq,
            value2: r.destination,
            value3: r.externalReference,
            value4: r.needsReconciliation ? t("（解除・再締め後の再照合が必要）") : t("（現在の確定版）"),
          })}
        </p>
      ))}
      {receipts.data?.nextCursor != null && (
        <button onClick={() => setAfter(receipts.data!.nextCursor!)}>{t("次の記録を表示")}</button>
      )}
      {after > 0 && <button onClick={() => setAfter(0)}>{t("先頭の記録へ")}</button>}
      {exported ? (
        <form aria-label={t("給与受領申告")} onSubmit={acknowledge.onSubmit}>
          <p>{t("この画面で最後に出力した締め連番{{value1}}を記録します。", { value1: exported.closingSeq })}</p>
          <p className="page-note">
            {t("ファイル照合値：")}
            <code className="wrap-code">{exported.hash}</code>
          </p>
          <Field label={t("給与連携先")}>
            <input name="destination" required maxLength={100} />
          </Field>
          <Field label={t("取込み結果を確認できる資料・番号")}>
            <input name="reference" required maxLength={200} />
          </Field>
          <Field label={t("受領確認日時（日本時間）")}>
            <input name="receivedAt" type="datetime-local" step="1" required />
          </Field>
          <Submit busy={acknowledge.busy}>{t("取込みを確認して受領申告")}</Submit>
          <FormStatus form={acknowledge} />
        </form>
      ) : (
        <p>{t("受領申告する確定版の給与CSVを、上のボタンから出力してください。")}</p>
      )}
      {versions.length > 1 && (
        <form aria-label={t("給与時間差分")} onSubmit={diff.onSubmit}>
          <div className="form-grid">
            <Field label={t("修正前の確定版")}>
              <select name="from" defaultValue={versions[0]}>
                {versions.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("修正後の確定版")}>
              <select name="to" defaultValue={versions.at(-1)}>
                {versions.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Submit busy={diff.busy}>{t("時間の差分を確認")}</Submit>
          <FormStatus form={diff} />
        </form>
      )}
      {difference && (
        <>
          <Notice>
            {difference.requiresPayrollReview
              ? t("変更があります。給与側の再計算・訂正を確認してください。")
              : t("時間数と氏名・社員番号に変更はありません。")}
          </Notice>
          {difference.rows
            .filter((r) => r.change !== "unchanged")
            .map((r) => (
              <article key={r.employeeId}>
                <h3>{r.afterIdentity?.name ?? r.beforeIdentity?.name}</h3>
                <p>
                  {t("社員番号：{{value1}} → {{value2}} ／ 氏名：{{value3}} → {{value4}}", {
                    value1: r.beforeIdentity?.code ?? "—",
                    value2: r.afterIdentity?.code ?? "—",
                    value3: r.beforeIdentity?.name ?? "—",
                    value4: r.afterIdentity?.name ?? "—",
                  })}
                </p>
                <p>
                  {t("確認事項：")}
                  {r.beforeReviewIssues.join("、") || t("なし")} → {r.afterReviewIssues.join("、") || t("なし")}
                </p>
                <p>
                  {t("休業資料の保存：{{value1}} → {{value2}}", {
                    value1: r.beforeAbsencesCaptured ? t("あり") : t("旧形式のため未記録"),
                    value2: r.afterAbsencesCaptured ? t("あり") : t("未記録"),
                  })}
                </p>
                <h4>{t("修正前の年休以外の休業")}</h4>
                {(r.beforeFlex || r.afterFlex) && (
                  <p>
                    {t(
                      "フレックス清算差分（秒）：不足 {{value1}}、法定内超過 {{value2}}、過去月由来の時間外 {{value3}}",
                      {
                        value1: (r.afterFlex?.shortageSeconds ?? 0) - (r.beforeFlex?.shortageSeconds ?? 0),
                        value2:
                          (r.afterFlex?.withinStatutoryExcessSeconds ?? 0) -
                          (r.beforeFlex?.withinStatutoryExcessSeconds ?? 0),
                        value3:
                          (r.afterFlex?.deferredOvertimeSeconds ?? 0) - (r.beforeFlex?.deferredOvertimeSeconds ?? 0),
                      },
                    )}
                  </p>
                )}
                {r.beforeAbsences.map((a) => (
                  <p key={a.id}>
                    {a.start}〜{a.end} ／ {a.kind} ／ {a.paid ? t("有給") : t("無給")} ／{" "}
                    {a.unit === "day" ? t("日単位") : t("1日{{value1}}秒", { value1: a.secondsPerDay ?? "—" })}
                  </p>
                ))}
                <h4>{t("修正後の年休以外の休業")}</h4>
                {r.afterAbsences.map((a) => (
                  <p key={a.id}>
                    {a.start}〜{a.end} ／ {a.kind} ／ {a.paid ? t("有給") : t("無給")} ／{" "}
                    {a.unit === "day" ? t("日単位") : t("1日{{value1}}秒", { value1: a.secondsPerDay ?? "—" })}
                  </p>
                ))}
                <p>
                  {t("実労働：{{value1}}秒 → {{value2}}秒（差 {{value3}}秒）", {
                    value1: r.seconds.workedSeconds.before,
                    value2: r.seconds.workedSeconds.after,
                    value3: r.seconds.workedSeconds.delta,
                  })}
                </p>
                <p>
                  {t(
                    "時間外差：{{value1}}秒 ／ 深夜差：{{value2}}秒 ／ 法定休日差：{{value3}}秒 ／ 年休差：{{value4}}秒",
                    {
                      value1: r.seconds.overtimeSeconds.delta,
                      value2: r.seconds.lateNightSeconds.delta,
                      value3: r.seconds.legalHolidaySeconds.delta,
                      value4: r.seconds.paidLeaveSeconds.delta,
                    },
                  )}
                </p>
              </article>
            ))}
        </>
      )}
    </Panel>
  );
}
