import { useEffect, useRef, useState } from "react";

import { punchLabels } from "../../../entities/attendance/index.ts";
import type { Workspace } from "../../../entities/workspace/index.ts";
import {
  availablePunches,
  clearPending,
  type PendingPunch,
  pendingKey,
  type PunchKind,
  readPending,
  storePending,
} from "../../../features/record-punch/index.ts";
import * as endpoints from "../../../shared/api/index.ts";
import { ApiError, messageOf } from "../../../shared/api/index.ts";
import type { AttendanceContext, Punch } from "../../../shared/api/index.ts";
import { useGet } from "../../../shared/api/index.ts";
import { t, useTranslation, intlLocale } from "../../../shared/i18n/index.ts";
import { timestamp } from "../../../shared/lib/format/index.ts";
import { Link } from "../../../shared/lib/navigation/index.ts";
import { Empty, LoadState, Notice, PageTitle, Panel } from "../../../shared/ui/index.ts";

// Access storage lazily so browser privacy restrictions are handled by the punch persistence boundary.
const storage = {
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
  removeItem: (key: string) => localStorage.removeItem(key),
};

export function PunchPage({ workspace }: { workspace: Workspace }) {
  useTranslation();
  const id = workspace.membership.employeeId;
  const context = useGet(workspace.request, endpoints.attendanceContext, id ? [id, undefined] : null);
  return (
    <>
      <PageTitle title={t("打刻")} description={t("今日の始まりと終わりを、正確に記録します。")} />
      <LoadState {...context} />
      {!id ? (
        <Empty title={t("従業員との紐付けがありません")}>
          <p>{t("従業員を指定した招待を受諾すると、打刻を利用できます。")}</p>
          {workspace.canManage && (
            <Link className="button primary" href="/invitations">
              {t("従業員を招待する")}
            </Link>
          )}
        </Empty>
      ) : (
        context.data && (
          <PunchBoard
            key={`${workspace.me.user.userId}:${workspace.membership.tenantId}:${id}`}
            workspace={workspace}
            context={context.data}
            refreshContext={context.reload}
          />
        )
      )}
    </>
  );
}
function PunchBoard({
  workspace,
  context,
  refreshContext,
}: {
  workspace: Workspace;
  context: AttendanceContext;
  refreshContext: () => void;
}) {
  useTranslation();
  const scope = pendingKey(workspace.me.user.userId, workspace.membership.tenantId, context.employeeId),
    [pending, setPending] = useState(() => readPending(storage, scope)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null),
    [success, setSuccess] = useState(false),
    [saved, setSaved] = useState<Punch | null>(null),
    lock = useRef(false);
  const [anchor, setAnchor] = useState({ now: context.serverTime, received: performance.now() }),
    [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    setAnchor({ now: context.serverTime, received: performance.now() });
  }, [context.serverTime]);
  const current = anchor.now + Math.floor((performance.now() - anchor.received) / 1000),
    w = context.workplaces.find((item) => item.id === context.currentWorkplaceId) ?? context.workplaces[0],
    zone = w?.timeZone ?? "Asia/Tokyo";
  const recent = useGet(workspace.request, endpoints.punches, [
      context.employeeId,
      { from: String(Math.max(0, context.serverTime - 7 * 86400)), to: String(context.serverTime + 300) },
      undefined,
    ]),
    rows = recent.data ?? [],
    last = rows.at(-1),
    latest = saved && (!last || saved.occurredAt >= last.occurredAt) ? saved : last,
    state =
      latest?.kind === "break_start"
        ? "break"
        : latest?.kind === "clock_in" || latest?.kind === "break_end"
          ? "working"
          : "outside",
    allowed = availablePunches(latest?.kind);
  const send = async (kind: PunchKind, retry?: PendingPunch) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    setSuccess(false);
    let operation = retry;
    try {
      if (!operation) {
        const clock = await workspace.request(endpoints.attendanceClock, [undefined]);
        setAnchor({ now: clock.now, received: performance.now() });
        operation = { key: crypto.randomUUID(), kind, occurredAt: clock.now };
        storePending(storage, scope, operation);
        setPending(operation);
      }
      const result = await workspace.request(endpoints.punch, [
        { kind: operation.kind, occurredAt: operation.occurredAt, source: "web" },
        { "idempotency-key": operation.key },
      ]);
      clearPending(storage, scope);
      setPending(null);
      setSaved(result);
      setSuccess(true);
      recent.reload();
      refreshContext();
    } catch (e) {
      if (e instanceof ApiError && [400, 404, 409].includes(e.status)) {
        clearPending(storage, scope);
        setPending(null);
      }
      setError(e);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <>
      <div className="punch-layout">
        <section className="clock-panel">
          <div className="clock-top">
            <span className={`status-badge ${state === "working" ? "working" : state === "break" ? "break" : ""}`}>
              <i />
              {state === "working" ? t("勤務中") : state === "break" ? t("休憩中") : t("勤務外")}
            </span>
            <span>{w?.name ?? t("事業場未設定")}</span>
          </div>
          <p className="clock-date">
            {new Intl.DateTimeFormat(intlLocale(), {
              timeZone: zone,
              year: "numeric",
              month: "long",
              day: "numeric",
              weekday: "long",
            }).format(current * 1000)}
          </p>
          <p className="clock-time" aria-label={t("現在時刻")}>
            {new Intl.DateTimeFormat(intlLocale(), {
              timeZone: zone,
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
              hour12: false,
            }).format(current * 1000)}
          </p>
          <p className="clock-person">
            {context.employeeName}
            <span>{zone === "Asia/Tokyo" ? t("日本時間") : zone}</span>
          </p>
          <div className="punch-actions">
            {(["clock_in", "clock_out", "break_start", "break_end"] as const).map((kind) => (
              <button
                key={kind}
                className={`punch-button ${kind === "clock_in" ? "in" : kind === "clock_out" ? "out" : "rest"}`}
                disabled={
                  busy ||
                  Boolean(pending) ||
                  !context.canPunch ||
                  !recent.loaded ||
                  Boolean(recent.error) ||
                  !allowed.includes(kind) ||
                  Boolean(latest && current <= latest.occurredAt)
                }
                onClick={() => void send(kind)}
              >
                <span aria-hidden="true">{kind === "clock_in" ? "↗" : kind === "clock_out" ? "↙" : "Ⅱ"}</span>
                {punchLabels()[kind]}
              </button>
            ))}
          </div>
          {latest && (
            <p className="last-punch">
              {t("直近の記録：{{value1}} {{value2}}", {
                value1: punchLabels()[latest.kind] ?? latest.kind,
                value2: timestamp(latest.occurredAt, zone),
              })}
            </p>
          )}
        </section>
        <aside className="punch-aside">
          <Panel title={t("今日も、おつかれさまです。")}>
            <p>{t("打刻は秒まで記録されます。勤務の状態に合わせて操作してください。")}</p>
            <Link className="button" href="/attendance">
              {t("勤怠の記録を見る ")}
              <span aria-hidden="true">→</span>
            </Link>
            {!context.canPunch && (
              <Notice>
                {t("現在は打刻できません。入社日・雇用条件・勤怠の割り当てを労務担当に確認してください。")}
              </Notice>
            )}
            {context.issues.includes("calendar") && (
              <Notice>{t("集計に必要な休日カレンダーが未設定です。労務担当に設定を依頼してください。")}</Notice>
            )}
            {context.issues.includes("supported_scope") && (
              <Notice>
                {t(
                  "この事業場の対応範囲が未確認です。労務担当者が設定画面で業種・勤務制度・他社雇用等の条件を確認してください。",
                )}
              </Notice>
            )}
          </Panel>
          {pending && (
            <Notice>
              <strong>{t("前回の打刻結果を確認できていません")}</strong>
              <p>
                {punchLabels()[pending.kind]} {timestamp(pending.occurredAt, zone)}
              </p>
              <p>
                {t(
                  "同じ操作を再送して、保存結果を確認できます。古い時刻の記録が未保存だった場合は、新しい時刻で自動登録しません。",
                )}
              </p>
              <button className="primary" disabled={busy} onClick={() => void send(pending.kind, pending)}>
                {busy ? t("確認中…") : t("前回の打刻を再送して確認")}
              </button>
            </Notice>
          )}
        </aside>
      </div>
      {error !== null && (
        <Notice tone="error">
          {error instanceof Error && error.message === "punch_storage_unavailable"
            ? t("再送に必要な情報を保存できません。ブラウザの保存設定を確認してください。")
            : messageOf(error)}
        </Notice>
      )}
      {success && saved && (
        <Notice tone="success">
          {t("{{value1}}を記録しました。{{value2}}", {
            value1: punchLabels()[saved.kind] ?? t("打刻"),
            value2: timestamp(saved.occurredAt, zone),
          })}
        </Notice>
      )}
      <Panel title={t("最近の打刻")} description={t("過去7日間の記録です。")}>
        <LoadState {...recent} />
        {recent.loaded && !rows.length ? (
          <p className="muted">{t("打刻はまだありません。")}</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">{t("日時")}</th>
                  <th scope="col">{t("記録")}</th>
                  <th scope="col">{t("打刻経路")}</th>
                </tr>
              </thead>
              <tbody>
                {rows
                  .toReversed()
                  .slice(0, 20)
                  .map((p) => (
                    <tr key={p.id}>
                      <td className="tabular">{timestamp(p.occurredAt, zone)}</td>
                      <td>
                        <span className="tag">{punchLabels()[p.kind] ?? t("打刻")}</span>
                      </td>
                      <td className="muted">
                        {p.source === "web"
                          ? "Web"
                          : p.source === "mobile"
                            ? t("モバイル")
                            : p.source === "api"
                              ? "API"
                              : t("承認された修正")}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
