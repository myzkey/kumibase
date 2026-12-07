import * as A from "@kumibase/attendance-domain";
import type {
  Actor,
  Clock,
  DataRevisionRepository,
  IdempotencyRepository,
  IdGenerator,
} from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import { payrollAbsenceFacts } from "./payroll-absence.ts";

type PayrollColumn = (typeof A.PAYROLL_TIME_COLUMNS)[number];
type VersionInput = { workplaceId: string; month: string; closingSeq: number };
export type PayrollReceiptInput = VersionInput & {
  exportHash: string;
  destination: string;
  externalReference: string;
  receivedAt: number;
  idempotencyKey: string;
};
export type PayrollReceipt = VersionInput & {
  receiptId: string;
  exportHash: string;
  destination: string;
  externalReference: string;
  receivedAt: number;
  recordedAt: number;
  recordedBy: string;
  unit: "seconds";
  acknowledgmentKind: "operator_report";
};
type HandoffUnitOfWork = {
  closingPeriods: Pick<A.ClosingPeriodRepository, "find" | "listSnapshots">;
  audit: Pick<P.AuditRepository, "append" | "listPage">;
  revision: DataRevisionRepository;
  idempotency: IdempotencyRepository;
  commit(): Promise<void>;
};
export type PayrollHandoffDeps = {
  uow: { begin(): HandoffUnitOfWork };
  clock: Clock;
  ids: IdGenerator;
  /** Reuse the canonical export; never hash a separately reconstructed CSV. */
  exportPayroll: (actor: Actor, input: VersionInput) => Promise<{ hash: string; closingSeq: number; unit: "seconds" }>;
};
const digest = async (value: string) =>
  P.Sha256Hex.of(
    [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(""),
  );
const positiveSeq = (seq: number) => P.requireInteger(seq, "closing_seq", 1, Number.MAX_SAFE_INTEGER);
const recordObject = (raw: unknown): Record<string, unknown> => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new P.ValidationError("invalid_payroll_receipt");
  return Object.fromEntries(Object.entries(raw));
};
const text = (raw: Record<string, unknown>, key: string): string => {
  const v = raw[key];
  if (typeof v !== "string") throw new P.ValidationError("invalid_payroll_receipt");
  return v;
};
const number = (raw: Record<string, unknown>, key: string): number => {
  const v = raw[key];
  if (typeof v !== "number" || !Number.isSafeInteger(v)) throw new P.ValidationError("invalid_payroll_receipt");
  return v;
};
function parseReceipt(raw: unknown): PayrollReceipt {
  const r = recordObject(raw);
  if (r.unit !== "seconds" || r.acknowledgmentKind !== "operator_report")
    throw new P.ValidationError("invalid_payroll_receipt");
  return {
    receiptId: P.requireUuid(text(r, "receiptId"), "receipt_id"),
    workplaceId: P.WorkplaceId.of(text(r, "workplaceId")).value,
    month: A.PayrollMonth.of(text(r, "month")).value,
    closingSeq: positiveSeq(number(r, "closingSeq")),
    exportHash: P.Sha256Hex.of(text(r, "exportHash")).value,
    destination: P.requireText(text(r, "destination"), "payroll_destination", 100),
    externalReference: P.requireText(text(r, "externalReference"), "payroll_external_reference", 200),
    receivedAt: P.Timestamp.of(number(r, "receivedAt")).value,
    recordedAt: P.Timestamp.of(number(r, "recordedAt")).value,
    recordedBy: P.UserId.of(text(r, "recordedBy")).value,
    unit: "seconds",
    acknowledgmentKind: "operator_report",
  };
}
type Identity = { employeeId: string; code: string; name: string; inputHash: string };
async function identity(snapshot: A.ClosingSnapshot): Promise<Identity> {
  if (!snapshot.manifest?.data.inputData) throw new P.ConflictError("closing_manifest_required");
  await snapshot.manifest.verifyInput();
  const value = recordObject(JSON.parse(snapshot.manifest.data.inputData)),
    employee = recordObject(value.employee);
  const employeeId = P.EmployeeId.of(text(employee, "id")).value;
  if (employeeId !== snapshot.employeeId.value) throw new P.ValidationError("payroll_snapshot_employee_mismatch");
  return {
    employeeId,
    code: text(employee, "code"),
    name: text(employee, "name"),
    inputHash: snapshot.manifest.data.inputHash,
  };
}
function reviewIssues(snapshot: A.ClosingSnapshot | undefined): string[] {
  if (!snapshot) return [];
  const data = recordObject(JSON.parse(snapshot.manifest!.data.inputData!)),
    review = data.closingReview;
  if (review && typeof review === "object" && "issues" in review && Array.isArray(review.issues))
    return review.issues.filter((v: unknown): v is string => typeof v === "string");
  return snapshot.report?.warnings.map((v) => v.code) ?? [];
}
function snapshotAbsences(snapshot: A.ClosingSnapshot | undefined) {
  if (!snapshot) return { captured: false, rows: [] };
  const input = recordObject(JSON.parse(snapshot.manifest!.data.inputData!));
  if (!("absences" in input)) return { captured: false, rows: [] };
  if (!snapshot.report) throw new P.ConflictError("closing_manifest_required");
  return { captured: true, rows: payrollAbsenceFacts(input, snapshot.report.period) };
}
export type PayrollTimeDelta = { before: number; after: number; delta: number };
export type PayrollRowChange = "added" | "removed" | "changed" | "unchanged";
function amounts(
  before: A.ClosingSnapshot | undefined,
  after: A.ClosingSnapshot | undefined,
): Record<PayrollColumn, PayrollTimeDelta> {
  const value = (key: PayrollColumn): PayrollTimeDelta => {
    const previous = before?.totals.get(key).seconds ?? 0,
      next = after?.totals.get(key).seconds ?? 0;
    return { before: previous, after: next, delta: next - previous };
  };
  return {
    workedSeconds: value("workedSeconds"),
    statutorySeconds: value("statutorySeconds"),
    withinScheduledSeconds: value("withinScheduledSeconds"),
    extraWithinStatutorySeconds: value("extraWithinStatutorySeconds"),
    overtimeSeconds: value("overtimeSeconds"),
    overtimeOver60hSeconds: value("overtimeOver60hSeconds"),
    lateNightSeconds: value("lateNightSeconds"),
    legalHolidaySeconds: value("legalHolidaySeconds"),
    paidLeaveSeconds: value("paidLeaveSeconds"),
  };
}

function flexFacts(snapshot: A.ClosingSnapshot | undefined) {
  const flex = snapshot?.flex;
  return flex
    ? {
        settlementClosed: flex.settlementClosed,
        shortageSeconds: flex.shortage.seconds,
        withinStatutoryExcessSeconds: flex.withinStatutoryExcess.seconds,
        deferredOvertimeSeconds: snapshot.totals.get("deferredOvertimeSeconds").seconds,
      }
    : null;
}
/** Time-only payroll handoff. Receipts are operator declarations, not proof of a remote import. */
export function createPayrollHandoff(deps: PayrollHandoffDeps) {
  const period = async (tx: HandoffUnitOfWork, actor: Actor, input: { workplaceId: string; month: string }) => {
    const p = await tx.closingPeriods.find(
      actor.membership.tenantId,
      P.WorkplaceId.of(input.workplaceId),
      A.PayrollMonth.of(input.month),
    );
    if (!p) throw new P.NotFoundError("closing_not_found");
    return p;
  };
  const snapshots = async (tx: HandoffUnitOfWork, actor: Actor, p: A.ClosingPeriod, seq: number) => {
    positiveSeq(seq);
    if (!p.events.some((e) => e.seq === seq && e.kind.value === "close"))
      throw new P.ConflictError("closing_version_not_found");
    const rows = await tx.closingPeriods.listSnapshots(actor.membership.tenantId, p.id, seq);
    if (!rows.length) throw new P.ConflictError("closing_manifest_required");
    if (
      new Set(rows.map((s) => s.employeeId.value)).size !== rows.length ||
      rows.some((s) => s.closingSeq !== seq || !s.closingPeriodId.equals(p.id))
    )
      throw new P.ValidationError("payroll_snapshot_mismatch");
    return rows;
  };
  return {
    async diff(
      actor: Actor,
      input: { workplaceId: string; month: string; fromClosingSeq: number; toClosingSeq: number },
    ) {
      actor.membership.authorize("attendance.export");
      if (positiveSeq(input.toClosingSeq) <= positiveSeq(input.fromClosingSeq))
        throw new P.ValidationError("payroll_diff_version_order");
      const tx = deps.uow.begin(),
        p = await period(tx, actor, input),
        before = await snapshots(tx, actor, p, input.fromClosingSeq),
        after = await snapshots(tx, actor, p, input.toClosingSeq);
      const old = new Map(before.map((s) => [s.employeeId.value, s])),
        next = new Map(after.map((s) => [s.employeeId.value, s]));
      const rows = [];
      for (const id of [...new Set([...old.keys(), ...next.keys()])].toSorted()) {
        const from = old.get(id),
          to = next.get(id),
          previous = from ? await identity(from) : null,
          current = to ? await identity(to) : null;
        const seconds = amounts(from, to);
        const beforeReviewIssues = reviewIssues(from),
          afterReviewIssues = reviewIssues(to);
        const beforeAbsence = snapshotAbsences(from),
          afterAbsence = snapshotAbsences(to),
          beforeAbsences = beforeAbsence.rows,
          afterAbsences = afterAbsence.rows;
        const timeChanged = A.PAYROLL_TIME_COLUMNS.some((key) => seconds[key].delta !== 0);
        const beforeFlex = flexFacts(from),
          afterFlex = flexFacts(to);
        const metadataChanged =
          JSON.stringify(beforeFlex) !== JSON.stringify(afterFlex) ||
          previous?.code !== current?.code ||
          previous?.name !== current?.name ||
          JSON.stringify(beforeReviewIssues) !== JSON.stringify(afterReviewIssues) ||
          JSON.stringify(beforeAbsences) !== JSON.stringify(afterAbsences) ||
          beforeAbsence.captured !== afterAbsence.captured;
        const change: PayrollRowChange = !from
          ? "added"
          : !to
            ? "removed"
            : timeChanged || metadataChanged
              ? "changed"
              : "unchanged";
        rows.push({
          employeeId: id,
          beforeFlex,
          afterFlex,
          beforeIdentity: previous,
          afterIdentity: current,
          beforeReviewIssues,
          afterReviewIssues,
          beforeAbsences,
          afterAbsences,
          beforeAbsencesCaptured: beforeAbsence.captured,
          afterAbsencesCaptured: afterAbsence.captured,
          change,
          seconds,
        });
      }
      const totals = amounts(undefined, undefined);
      for (const row of rows)
        for (const key of A.PAYROLL_TIME_COLUMNS) {
          totals[key].before += row.seconds[key].before;
          totals[key].after += row.seconds[key].after;
          totals[key].delta += row.seconds[key].delta;
        }
      return {
        workplaceId: p.workplaceId.value,
        month: p.month.value,
        fromClosingSeq: input.fromClosingSeq,
        toClosingSeq: input.toClosingSeq,
        unit: "seconds" as const,
        rows,
        totals,
        requiresPayrollReview: rows.some((r) => r.change !== "unchanged"),
      };
    },
    async acknowledge(actor: Actor, input: PayrollReceiptInput): Promise<PayrollReceipt> {
      actor.membership.authorize("attendance.export");
      const normalized = {
        workplaceId: P.WorkplaceId.of(input.workplaceId).value,
        month: A.PayrollMonth.of(input.month).value,
        closingSeq: positiveSeq(input.closingSeq),
        exportHash: P.Sha256Hex.of(input.exportHash).value,
        destination: P.requireText(input.destination, "payroll_destination", 100),
        externalReference: P.requireText(input.externalReference, "payroll_external_reference", 200),
        receivedAt: P.Timestamp.of(input.receivedAt).value,
      };
      if (!/^[A-Za-z0-9._:-]{1,128}$/.test(input.idempotencyKey))
        throw new P.ValidationError("invalid_idempotency_key");
      const key = `payroll-receipt:${(await digest(input.idempotencyKey)).value}`,
        requestHash = await digest(JSON.stringify(normalized)),
        t = actor.membership.tenantId;
      const replay = async (tx: HandoffUnitOfWork) => {
        const stored = await tx.idempotency.find(t, actor.userId, key);
        if (!stored) return null;
        if (!stored.requestHash.equals(requestHash)) throw new P.ConflictError("idempotency_key_reused");
        return parseReceipt(JSON.parse(stored.response));
      };
      for (let attempt = 0; attempt < 3; attempt++) {
        const tx = deps.uow.begin(),
          p = await period(tx, actor, normalized),
          existing = await replay(tx);
        if (existing) return existing;
        const revision = await tx.revision.read(t);
        await snapshots(tx, actor, p, normalized.closingSeq);
        const closedAt = p.events.find((e) => e.seq === normalized.closingSeq)!.at.value,
          stamp = P.Timestamp.of(deps.clock.now());
        if (normalized.receivedAt < closedAt || normalized.receivedAt > stamp.value)
          throw new P.ValidationError("invalid_payroll_received_at");
        const exported = await deps.exportPayroll(actor, normalized);
        if (
          exported.closingSeq !== normalized.closingSeq ||
          exported.unit !== "seconds" ||
          exported.hash !== normalized.exportHash
        )
          throw new P.ConflictError("payroll_export_hash_mismatch");
        const receipt: PayrollReceipt = {
          ...normalized,
          receiptId: P.requireUuid(deps.ids.next(), "receipt_id"),
          recordedBy: actor.userId.value,
          recordedAt: stamp.value,
          unit: "seconds",
          acknowledgmentKind: "operator_report",
        };
        tx.audit.append(
          P.auditRecordFromEvent(
            t,
            actor.userId,
            {
              type: P.AuditAction.of("payroll.received"),
              subject: P.AuditSubject.ref("closing_period", p.id),
              occurredAt: stamp,
              data: P.AuditData.of({ ...receipt, schemaVersion: 1 }),
            },
            actor.auditContext,
          ),
        );
        tx.idempotency.add(t, {
          key,
          userId: actor.userId,
          requestHash,
          response: JSON.stringify(receipt),
          createdAt: stamp,
        });
        tx.revision.expect(t, revision);
        try {
          await tx.commit();
          return receipt;
        } catch (error) {
          if (!(error instanceof P.ConflictError) || error.code !== "conflict") throw error;
          const winner = await replay(deps.uow.begin());
          if (winner) return winner;
          if (attempt === 2) throw error;
        }
      }
      throw new P.ConflictError("payroll_receipt_conflict");
    },
    async receipts(actor: Actor, input: { workplaceId: string; month: string; after?: number; limit?: number }) {
      actor.membership.authorize("attendance.export");
      const after = P.requireInteger(input.after ?? 0, "audit_cursor", 0, Number.MAX_SAFE_INTEGER),
        limit = P.requireInteger(input.limit ?? 100, "audit_limit", 1, 200);
      const tx = deps.uow.begin(),
        p = await period(tx, actor, input),
        page = await tx.audit.listPage(actor.membership.tenantId, after, limit);
      const rows = page
        .filter(
          (record) =>
            record.action.value === "payroll.received" &&
            record.subject.value === P.AuditSubject.ref("closing_period", p.id).value,
        )
        .map((record) => Object.assign({}, parseReceipt(record.data.value), { auditId: record.id.value }));
      return {
        workplaceId: p.workplaceId.value,
        month: p.month.value,
        currentClosingSeq: p.closedSeq,
        isClosed: p.isClosed,
        rows: rows.map((r) =>
          Object.assign({}, r, { needsReconciliation: !p.isClosed || r.closingSeq !== p.closedSeq }),
        ),
        nextCursor: page.length === limit ? page.at(-1)!.id.value : null,
      };
    },
  };
}
