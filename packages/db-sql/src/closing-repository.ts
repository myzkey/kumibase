import * as A from "@kumibase/attendance-domain";
import { EmployeeId, type TenantId, UserId, Version } from "@kumibase/platform-domain";

import type { Row } from "./executor.ts";
import {
  additions,
  insert,
  read,
  remember,
  type RepositoryContext,
  type Values,
  updateVersion,
} from "./repository-context.ts";
import { RowShapeError, json, num, numOrNull, object, str, strOrNull, ts } from "./row.ts";

const eventRows = (p: A.ClosingPeriod): Values[] =>
  p.events.map((e) => ({
    tenant_id: p.tenantId.value,
    closing_period_id: p.id.value,
    seq: e.seq,
    event: e.kind.value,
    actor: e.by.value,
    reason: e.reason?.value ?? null,
    occurred_at: e.at.value,
  }));
function totals(row: Row): A.AttendanceTotals {
  const r = object(json(row, "totals"));
  return A.AttendanceTotals.of({
    ...(r.deferredOvertimeSeconds === undefined ? {} : { deferredOvertimeSeconds: num(r, "deferredOvertimeSeconds") }),
    workedSeconds: num(r, "workedSeconds"),
    statutorySeconds: num(r, "statutorySeconds"),
    withinScheduledSeconds: num(r, "withinScheduledSeconds"),
    extraWithinStatutorySeconds: num(r, "extraWithinStatutorySeconds"),
    overtimeSeconds: num(r, "overtimeSeconds"),
    overtimeOver60hSeconds: num(r, "overtimeOver60hSeconds"),
    lateNightSeconds: num(r, "lateNightSeconds"),
    legalHolidaySeconds: num(r, "legalHolidaySeconds"),
    paidLeaveSeconds: num(r, "paidLeaveSeconds"),
  });
}
function flex(row: Row): A.FlexClosingSummary | null {
  const raw = object(json(row, "totals")).flex;
  if (raw === undefined || raw === null) return null; // 既存の固定・変形の写しも読める。
  const value = object(raw),
    summary = object(value.summary);
  if (typeof value.settlementClosed !== "boolean") throw new RowShapeError("invalid flex settlementClosed");
  return A.FlexClosingSummary.of({
    actualSeconds: num(value, "actualSeconds"),
    leaveSeconds: num(value, "leaveSeconds"),
    legalFrameSeconds: num(value, "legalFrameSeconds"),
    contractSeconds: num(value, "contractSeconds"),
    ...(value.settlementContractSeconds === undefined
      ? {}
      : { settlementContractSeconds: num(value, "settlementContractSeconds") }),
    monthlyAverageFrameSeconds: numOrNull(value, "monthlyAverageFrameSeconds"),
    withinStatutoryExcessSeconds: num(value, "withinStatutoryExcessSeconds"),
    shortageSeconds: num(value, "shortageSeconds"),
    settlementClosed: value.settlementClosed,
    summary: {
      ...(summary.legalFrameNumerator === undefined
        ? {}
        : { legalFrameNumerator: num(summary, "legalFrameNumerator") }),
      actualSeconds: num(summary, "actualSeconds"),
      leaveSeconds: num(summary, "leaveSeconds"),
      legalFrameSeconds: num(summary, "legalFrameSeconds"),
      contractSeconds: num(summary, "contractSeconds"),
      overtimeSeconds: num(summary, "overtimeSeconds"),
    },
  });
}
export function closingRepository(c: RepositoryContext): A.ClosingPeriodRepository {
  return {
    async find(t, w, month) {
      const rows = await read(
        c,
        t,
        "SELECT p.*, e.seq, e.event, e.actor, e.reason, e.occurred_at FROM closing_periods p LEFT JOIN closing_events e ON e.tenant_id = p.tenant_id AND e.closing_period_id = p.id WHERE p.tenant_id = ? AND p.workplace_id = ? AND p.period = ? ORDER BY e.seq",
        [w.value, month.value],
      );
      const r = rows[0];
      if (!r) return null;
      const events: A.ClosingEvent[] = rows
        .filter((v) => numOrNull(v, "seq") !== null)
        .map((v) => {
          const reason = strOrNull(v, "reason");
          return {
            seq: num(v, "seq"),
            kind: A.ClosingEventKind.of(str(v, "event")),
            by: UserId.of(str(v, "actor")),
            reason: reason === null ? null : A.Reason.of(reason),
            at: ts(v, "occurred_at"),
          };
        });
      const p = A.ClosingPeriod.reconstitute({
        id: A.ClosingPeriodId.of(str(r, "id")),
        tenantId: t,
        workplaceId: w,
        month,
        version: Version.of(num(r, "version")),
        events,
      });
      return remember(p, eventRows(p));
    },
    add(p) {
      insert(c, p.tenantId, "closing_periods", {
        id: p.id.value,
        tenant_id: p.tenantId.value,
        workplace_id: p.workplaceId.value,
        period: p.month.value,
        version: p.version.value,
      });
      for (const e of eventRows(p)) insert(c, p.tenantId, "closing_events", e);
    },
    guardOpen(p) {
      p.ensureOpen();
      updateVersion(c, p.tenantId, "closing_periods", { id: p.id.value }, p.version, {});
    },
    update(p) {
      const rows = additions(p, eventRows(p));
      updateVersion(c, p.tenantId, "closing_periods", { id: p.id.value }, p.version, {});
      for (const e of rows) insert(c, p.tenantId, "closing_events", e);
    },
    addSnapshots(t, snapshots) {
      for (const s of snapshots)
        c.defer(t, async () => {
          await s.manifest?.verifyInput();
          const data = JSON.stringify({
            ...s.totals.toJSON(),
            ...(s.flex ? { flex: s.flex.toJSON() } : {}),
            manifest: s.manifest?.toJSON() ?? null,
            report: s.report,
          });
          return [
            {
              sql: "INSERT INTO closing_results (tenant_id,closing_period_id,closing_seq,employee_id,totals,engine_version) VALUES (?,?,?,?,?,?)",
              params: [t.value, s.closingPeriodId.value, s.closingSeq, s.employeeId.value, data, s.engineVersion.value],
            },
          ];
        });
    },
    async listSnapshots(t: TenantId, id: A.ClosingPeriodId, seq: number) {
      const snapshots = (
        await read(
          c,
          t,
          "SELECT * FROM closing_results WHERE tenant_id = ? AND closing_period_id = ? AND closing_seq = ? ORDER BY employee_id",
          [id.value, seq],
        )
      ).map((r) =>
        A.ClosingSnapshot.reconstitute({
          closingPeriodId: id,
          closingSeq: num(r, "closing_seq"),
          employeeId: EmployeeId.of(str(r, "employee_id")),
          totals: totals(r),
          flex: flex(r),
          engineVersion: A.EngineVersion.of(str(r, "engine_version")),
          manifest: object(json(r, "totals")).manifest
            ? A.CalculationManifest.fromJSON(object(json(r, "totals")).manifest)
            : null,
          report: storedReport(object(json(r, "totals")).report),
        }),
      );
      for (const snapshot of snapshots) await snapshot.manifest?.verifyInput();
      return snapshots;
    },
  };
}

function storedReport(raw: unknown): A.ClosingSnapshot["report"] {
  if (raw === undefined || raw === null) return null;
  const r = object(raw);
  if (
    !Array.isArray(r.days) ||
    !Array.isArray(r.warnings) ||
    !["fixed", "flex", "monthly_variable"].includes(String(r.workSystem))
  )
    throw new RowShapeError("invalid closing report");
  const period = object(r.period);
  if (typeof period.start !== "string" || typeof period.end !== "string")
    throw new RowShapeError("invalid closing report period");
  // 署名された入力と一緒に保存したCalculationResult。金額等を追加しない。
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 保存したJSON境界。形とドメインの時間数を直後に検査しHTTP契約でも検証する。
  const result = r as NonNullable<A.ClosingSnapshot["report"]>;
  A.AttendanceTotals.of(result.totals);
  return result;
}
