import { createHash } from "node:crypto";

import * as A from "@kumibase/attendance-domain";
import type { Actor, IdempotencyRecord } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";
import { describe, it, expect, vi } from "vitest";

import { createPayrollHandoff, type PayrollHandoffDeps, type PayrollReceiptInput } from "./payroll-handoff.ts";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const uid = () => crypto.randomUUID();
async function fixture() {
  const tenant = P.TenantId.of(uid()),
    workplace = P.WorkplaceId.of(uid()),
    employee = P.EmployeeId.of(uid()),
    user = P.UserId.of(uid());
  const actor: Actor = {
    userId: user,
    email: P.EmailAddress.of("payroll@example.com"),
    membership: P.Membership.create({
      id: P.MembershipId.of(uid()),
      tenantId: tenant,
      userId: user,
      kind: P.MembershipKind.of("external"),
      employeeId: null,
      roles: P.RoleSet.of(["hr"]),
      createdAt: P.Timestamp.of(1),
    }),
    auditContext: { requestId: uid(), ip: "127.0.0.1" },
  };
  const period = A.ClosingPeriod.open({
    id: A.ClosingPeriodId.of(uid()),
    tenantId: tenant,
    workplaceId: workplace,
    month: A.PayrollMonth.of("2026-04"),
  });
  const snapshot = (
    id: P.EmployeeId,
    name: string,
    worked: number,
    reviewIssues?: readonly string[],
    absences?: readonly unknown[],
  ) => {
    const inputData = JSON.stringify({
      employee: { id: id.value, code: id.value.slice(0, 8), name },
      ...(reviewIssues ? { closingReview: { issues: reviewIssues } } : {}),
      ...(absences ? { absences } : {}),
    });
    const totals = {
      workedSeconds: worked,
      statutorySeconds: worked,
      withinScheduledSeconds: worked,
      extraWithinStatutorySeconds: 0,
      overtimeSeconds: 0,
      overtimeOver60hSeconds: 0,
      lateNightSeconds: 0,
      legalHolidaySeconds: 0,
      paidLeaveSeconds: 0,
    };
    return A.ClosingSnapshot.take({
      period,
      employeeId: id,
      totals: A.AttendanceTotals.of({
        workedSeconds: worked,
        statutorySeconds: worked,
        withinScheduledSeconds: worked,
        extraWithinStatutorySeconds: 0,
        overtimeSeconds: 0,
        overtimeOver60hSeconds: 0,
        lateNightSeconds: 0,
        legalHolidaySeconds: 0,
        paidLeaveSeconds: 0,
      }),
      engineVersion: A.EngineVersion.of("test"),
      report: {
        period: { start: "2026-04-01", end: "2026-04-30" },
        workSystem: "fixed",
        days: [],
        totals,
        flex: null,
        warnings: [],
      },
      manifest: A.CalculationManifest.of({
        ruleVersion: "jp-test",
        inputHash: P.Sha256Hex.of(sha(inputData)),
        capturedAt: P.Timestamp.of(period.closedSeq === 1 ? 100 : 120),
        inputVersions: ["v1"],
        inputData,
      }),
    });
  };
  period.close({ by: user, now: P.Timestamp.of(100) });
  const first = snapshot(employee, "旧氏名", 28800);
  period.reopen({ by: user, reason: A.Reason.of("訂正"), now: P.Timestamp.of(110) });
  period.close({ by: user, now: P.Timestamp.of(120) });
  const next = snapshot(employee, "新氏名", 25200);
  const snapshots = new Map<number, A.ClosingSnapshot[]>([
    [1, [first]],
    [3, [next]],
  ]);
  const audits: P.AuditRecord[] = [],
    idempotency = new Map<string, IdempotencyRecord>();
  let revision = 1,
    failCommit = false;
  const key = (t: P.TenantId, u: P.UserId, k: string) => `${t.value}:${u.value}:${k}`;
  const uow: PayrollHandoffDeps["uow"] = {
    begin() {
      const pendingAudit: P.NewAuditRecord[] = [],
        pendingKeys: { tenant: P.TenantId; record: IdempotencyRecord }[] = [];
      let expected: number | null = null;
      return {
        closingPeriods: {
          async find(t, w, m) {
            return t.equals(tenant) && w.equals(workplace) && m.equals(period.month) ? period : null;
          },
          async listSnapshots(t, id, seq) {
            return t.equals(tenant) && id.equals(period.id) ? (snapshots.get(seq) ?? []) : [];
          },
        },
        audit: {
          append(record) {
            pendingAudit.push(record);
          },
          async listPage(t, after, limit) {
            return audits.filter((a) => a.tenantId.equals(t) && a.id.value > after).slice(0, limit);
          },
        },
        revision: {
          async read() {
            return revision;
          },
          expect(_t, value) {
            expected = value;
          },
        },
        idempotency: {
          async find(t, u, k) {
            return idempotency.get(key(t, u, k)) ?? null;
          },
          add(t, record) {
            pendingKeys.push({ tenant: t, record });
          },
        },
        async commit() {
          if (failCommit) throw new Error("storage_failure");
          if (expected !== null && revision !== expected) throw new P.ConflictError("conflict");
          if (pendingKeys.some((p) => idempotency.has(key(p.tenant, p.record.userId, p.record.key))))
            throw new P.ConflictError("conflict");
          for (const record of pendingAudit)
            audits.push({ ...record, id: P.AuditRecordId.of(audits.length + 1), seal: null });
          for (const p of pendingKeys) idempotency.set(key(p.tenant, p.record.userId, p.record.key), p.record);
          if (pendingKeys.length) revision++;
        },
      };
    },
  };
  const hashes = new Map([
    [1, sha("canonical-old-csv")],
    [3, sha("canonical-new-csv")],
  ]);
  const exportPayroll = vi.fn<PayrollHandoffDeps["exportPayroll"]>(async (_actor, input) => ({
    hash: hashes.get(input.closingSeq)!,
    closingSeq: input.closingSeq,
    unit: "seconds" as const,
  }));
  const service = createPayrollHandoff({ uow, clock: { now: () => 200 }, ids: { next: uid }, exportPayroll });
  const input: PayrollReceiptInput = {
    workplaceId: workplace.value,
    month: "2026-04",
    closingSeq: 3,
    exportHash: hashes.get(3)!,
    destination: "外部給与システム",
    externalReference: "import-001",
    receivedAt: 150,
    idempotencyKey: uid(),
  };
  return {
    tenant,
    workplace,
    employee,
    actor,
    period,
    snapshot,
    snapshots,
    audits,
    idempotency,
    exportPayroll,
    hashes,
    service,
    input,
    uow,
    fail: () => {
      failCommit = true;
    },
  };
}
describe("給与向け時間出力の差分と受領申告", () => {
  it("非年休の有給無給区分だけの変更とlegacy未記録を給与再確認の対象にする", async () => {
    const f = await fixture();
    const absent = {
      id: uid(),
      kind: "special",
      start: "2026-04-01",
      end: "2026-04-30",
      unit: "day",
      secondsPerDay: null,
      paid: true,
      attendanceTreatment: "ordinary_absence",
      cancelledAt: null,
    };
    f.snapshots.set(3, [f.snapshot(f.employee, "旧氏名", 28800, [], [absent])]);
    const result = await f.service.diff(f.actor, { ...f.input, fromClosingSeq: 1, toClosingSeq: 3 });
    expect(result.rows[0]).toMatchObject({
      change: "changed",
      beforeAbsences: [],
      afterAbsences: [{ id: absent.id, paid: true }],
      beforeAbsencesCaptured: false,
      afterAbsencesCaptured: true,
    });
    expect(result.totals.workedSeconds.delta).toBe(0);
    expect(result.requiresPayrollReview).toBe(true);
    f.snapshots.set(3, [f.snapshot(f.employee, "旧氏名", 28800, [], [])]);
    const empty = await f.service.diff(f.actor, { ...f.input, fromClosingSeq: 1, toClosingSeq: 3 });
    expect(empty.rows[0]).toMatchObject({
      beforeAbsences: [],
      afterAbsences: [],
      beforeAbsencesCaptured: false,
      afterAbsencesCaptured: true,
      change: "changed",
    });
  });
  it("時間と氏名が同じでもCSV確認事項が変われば給与再確認を要求する", async () => {
    const f = await fixture();
    f.snapshots.set(3, [f.snapshot(f.employee, "旧氏名", 28800)]);
    const unchanged = await f.service.diff(f.actor, { ...f.input, fromClosingSeq: 1, toClosingSeq: 3 });
    expect(unchanged.rows[0]!.change).toBe("unchanged");
    expect(unchanged.requiresPayrollReview).toBe(false);
    f.snapshots.set(3, [f.snapshot(f.employee, "旧氏名", 28800, ["special_clause_procedure_unfulfilled"])]);
    const changed = await f.service.diff(f.actor, { ...f.input, fromClosingSeq: 1, toClosingSeq: 3 });
    expect(changed.rows[0]).toMatchObject({
      change: "changed",
      beforeReviewIssues: [],
      afterReviewIssues: ["special_clause_procedure_unfulfilled"],
    });
    expect(changed.totals.workedSeconds.delta).toBe(0);
    expect(changed.requiresPayrollReview).toBe(true);
  });
  it("旧版8時間から新版7時間への負差分と名前変更をimmutableな写しから算出する", async () => {
    const f = await fixture(),
      result = await f.service.diff(f.actor, { ...f.input, fromClosingSeq: 1, toClosingSeq: 3 });
    expect(result.unit).toBe("seconds");
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.change).toBe("changed");
    expect(result.rows[0]!.seconds.workedSeconds).toEqual({ before: 28800, after: 25200, delta: -3600 });
    expect(result.rows[0]!.beforeIdentity?.name).toBe("旧氏名");
    expect(result.rows[0]!.afterIdentity?.name).toBe("新氏名");
    expect(result.totals.workedSeconds.delta).toBe(-3600);
    expect(result.requiresPayrollReview).toBe(true);
    expect(f.snapshots.get(1)![0]!.totals.get("workedSeconds").seconds).toBe(28800);
  });
  it("追加と削除の従業員を失わず、区分ごとの総差分を求める", async () => {
    const f = await fixture(),
      removed = P.EmployeeId.of(uid()),
      added = P.EmployeeId.of(uid());
    const oldExtra = A.ClosingSnapshot.reconstitute({
      closingPeriodId: f.period.id,
      closingSeq: 1,
      employeeId: removed,
      totals: A.AttendanceTotals.of({
        workedSeconds: 14400,
        statutorySeconds: 14400,
        withinScheduledSeconds: 14400,
        extraWithinStatutorySeconds: 0,
        overtimeSeconds: 0,
        overtimeOver60hSeconds: 0,
        lateNightSeconds: 0,
        legalHolidaySeconds: 0,
        paidLeaveSeconds: 0,
      }),
      engineVersion: A.EngineVersion.of("test"),
      manifest: f.snapshot(removed, "削除された対象", 14400).manifest,
    });
    f.snapshots.get(1)!.push(oldExtra);
    f.snapshots.get(3)!.push(f.snapshot(added, "追加された対象", 7200));
    const result = await f.service.diff(f.actor, { ...f.input, fromClosingSeq: 1, toClosingSeq: 3 });
    expect(result.rows.find((r) => r.employeeId === removed.value)!.change).toBe("removed");
    expect(result.rows.find((r) => r.employeeId === added.value)!.change).toBe("added");
    expect(result.totals.workedSeconds.delta).toBe(-10800);
  });
  it("受領は指定版とcanonical CSV hashに結び付き、監査と冪等記録を一緒に保持する", async () => {
    const f = await fixture(),
      receipt = await f.service.acknowledge(f.actor, f.input);
    expect(receipt.closingSeq).toBe(3);
    expect(receipt.acknowledgmentKind).toBe("operator_report");
    expect(f.audits).toHaveLength(1);
    expect(f.idempotency.size).toBe(1);
    expect(f.audits[0]!.data.value.auditRequestId).toBe(f.actor.auditContext!.requestId);
    expect(await f.service.acknowledge(f.actor, f.input)).toEqual(receipt);
    expect(f.exportPayroll).toHaveBeenCalledTimes(1);
    expect(f.audits).toHaveLength(1);
    const page = await f.service.receipts(f.actor, f.input);
    expect(page.rows[0]!.needsReconciliation).toBe(false);
  });
  it("同じキーの別内容・異なる出力hash・不正な受領時刻では記録を作らない", async () => {
    const f = await fixture();
    await expect(f.service.acknowledge(f.actor, { ...f.input, exportHash: sha("wrong") })).rejects.toMatchObject({
      code: "payroll_export_hash_mismatch",
    });
    await expect(f.service.acknowledge(f.actor, { ...f.input, receivedAt: 119 })).rejects.toMatchObject({
      code: "invalid_payroll_received_at",
    });
    await expect(f.service.acknowledge(f.actor, { ...f.input, receivedAt: 201 })).rejects.toMatchObject({
      code: "invalid_payroll_received_at",
    });
    expect(f.audits).toEqual([]);
    expect(f.idempotency.size).toBe(0);
    await f.service.acknowledge(f.actor, f.input);
    await expect(f.service.acknowledge(f.actor, { ...f.input, externalReference: "別受領番号" })).rejects.toMatchObject(
      { code: "idempotency_key_reused" },
    );
    expect(f.audits).toHaveLength(1);
  });
  it("同じ受領の同時再送は一度だけ追記する", async () => {
    const f = await fixture();
    const results = await Promise.all([
      f.service.acknowledge(f.actor, f.input),
      f.service.acknowledge(f.actor, f.input),
    ]);
    expect(results[0]).toEqual(results[1]);
    expect(f.audits.filter((a) => a.action.value === "payroll.received")).toHaveLength(1);
    expect(f.idempotency.size).toBe(1);
  });
  it("保存失敗では監査も受領再送記録も残さない", async () => {
    const f = await fixture();
    f.fail();
    await expect(f.service.acknowledge(f.actor, f.input)).rejects.toThrow(/storage_failure/);
    expect(f.audits).toEqual([]);
    expect(f.idempotency.size).toBe(0);
  });
  it("旧版受領は削除せず要再照合を返し、監査ページの空振りでもcursorを進める", async () => {
    const f = await fixture(),
      tx = f.uow.begin();
    tx.audit.append(
      P.auditRecordFromEvent(f.tenant, f.actor.userId, {
        type: P.AuditAction.of("attendance.review"),
        subject: P.AuditSubject.ref("employee", f.employee),
        occurredAt: P.Timestamp.of(130),
        data: P.AuditData.of({ reviewed: true }),
      }),
    );
    await tx.commit();
    await f.service.acknowledge(f.actor, { ...f.input, closingSeq: 1, exportHash: f.hashes.get(1)! });
    const first = await f.service.receipts(f.actor, { ...f.input, limit: 1 });
    expect(first.rows).toEqual([]);
    expect(first.nextCursor).toBe(1);
    const second = await f.service.receipts(f.actor, { ...f.input, limit: 1, after: first.nextCursor! });
    expect(second.rows).toHaveLength(1);
    expect(second.rows[0]!.closingSeq).toBe(1);
    expect(second.rows[0]!.needsReconciliation).toBe(true);
  });
  it("他テナント・権限不足・存在しない締め版を拒否する", async () => {
    const f = await fixture(),
      foreignTenant = P.TenantId.of(uid()),
      foreign = {
        ...f.actor,
        membership: P.Membership.create({
          id: P.MembershipId.of(uid()),
          tenantId: foreignTenant,
          userId: f.actor.userId,
          employeeId: null,
          kind: P.MembershipKind.of("external"),
          roles: P.RoleSet.of(["admin"]),
          createdAt: P.Timestamp.of(1),
        }),
      };
    await expect(f.service.receipts(foreign, f.input)).rejects.toMatchObject({ code: "closing_not_found" });
    const member = {
      ...f.actor,
      membership: P.Membership.create({
        id: P.MembershipId.of(uid()),
        tenantId: f.tenant,
        userId: f.actor.userId,
        employeeId: f.employee,
        kind: P.MembershipKind.of("employee"),
        roles: P.RoleSet.of(["member"]),
        createdAt: P.Timestamp.of(1),
      }),
    };
    await expect(f.service.diff(member, { ...f.input, fromClosingSeq: 1, toClosingSeq: 3 })).rejects.toBeInstanceOf(
      P.ForbiddenError,
    );
    await expect(f.service.acknowledge(f.actor, { ...f.input, closingSeq: 2 })).rejects.toMatchObject({
      code: "closing_version_not_found",
    });
    expect(f.audits).toEqual([]);
  });
});
