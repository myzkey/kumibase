import type { Actor, IdempotencyRecord } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";
import { describe, it, expect } from "vitest";

import { createLaborRecords, type InventoryEntry, type LaborRecordsDeps } from "./labor-records.ts";

const uid = () => crypto.randomUUID();
const on = "2026-04-01",
  now = Date.parse("2026-04-02T00:00:00Z") / 1000;
function fixture() {
  const tenant = P.TenantId.of(uid());
  const employee = P.Employee.register({
    id: P.EmployeeId.of(uid()),
    tenantId: tenant,
    code: P.EmployeeCode.of("E1"),
    name: P.PersonName.of("従業員"),
    nameKana: null,
    hireDate: P.CalendarDate.of("2020-01-01"),
    now: P.Timestamp.of(1),
  });
  employee.retire(P.CalendarDate.of(on), P.Timestamp.of(now));
  const actor = (t: P.TenantId, id: P.EmployeeId | null, roles: string[]): Actor => {
    const userId = P.UserId.of(uid());
    return {
      userId,
      email: P.EmailAddress.of("labor@example.com"),
      membership: P.Membership.create({
        id: P.MembershipId.of(uid()),
        tenantId: t,
        userId,
        kind: P.MembershipKind.of(id ? "employee" : "external"),
        employeeId: id,
        roles: P.RoleSet.of(roles),
        createdAt: P.Timestamp.of(1),
      }),
      auditContext: { requestId: uid(), ip: null },
    };
  };
  const hr = actor(tenant, null, ["hr"]),
    self = actor(tenant, employee.id, ["member"]),
    foreign = actor(P.TenantId.of(uid()), null, ["admin"]);
  const audits: P.AuditRecord[] = [],
    keys = new Map<string, IdempotencyRecord>();
  let revision = 1,
    fail = false;
  const keyOf = (t: P.TenantId, u: P.UserId, k: string) => `${t.value}:${u.value}:${k}`;
  const uow: LaborRecordsDeps["uow"] = {
    begin() {
      const pendingAudit: P.NewAuditRecord[] = [],
        pendingKeys: { t: P.TenantId; r: IdempotencyRecord }[] = [];
      let expected: number | null = null;
      return {
        employees: {
          async findById(t, id) {
            return t.equals(tenant) && id.equals(employee.id) ? employee : null;
          },
          async listByTenant(t) {
            return t.equals(tenant) ? [employee] : [];
          },
          add() {
            throw new Error("not_used");
          },
          update() {
            throw new Error("not_used");
          },
        },
        audit: {
          append(r) {
            pendingAudit.push(r);
          },
          async listPage(t, after, limit) {
            return audits.filter((r) => r.tenantId.equals(t) && r.id.value > after).slice(0, limit);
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
            return keys.get(keyOf(t, u, k)) ?? null;
          },
          add(t, r) {
            pendingKeys.push({ t, r });
          },
        },
        async commit() {
          if (fail) throw new Error("storage_failure");
          if (expected !== null && expected !== revision) throw new P.ConflictError("conflict");
          for (const r of pendingAudit) audits.push({ ...r, id: P.AuditRecordId.of(audits.length + 1), seal: null });
          for (const { t, r } of pendingKeys) keys.set(keyOf(t, r.userId, r.key), r);
          if (pendingKeys.length) revision++;
        },
      };
    },
  };
  const service = createLaborRecords({
    uow,
    clock: { now: () => now },
    ids: { next: uid },
    retentionPolicy: P.RecordRetentionPolicy.of(P.RetentionYears.of(5), P.RetentionYears.of(5)),
  });
  const input = {
    employeeId: employee.id.value,
    documentReference: "文書保管庫/契約2026",
    documentHash: "a".repeat(64),
    deliveredOn: on,
    method: "paper" as const,
    idempotencyKey: uid(),
  };
  const entries: InventoryEntry[] = P.RETAINED_RECORD_KINDS.map((kind) => ({
    kind,
    lastEntry: kind === "worker_register" ? null : on,
    paymentDue: kind === "attendance" ? "2026-04-25" : null,
    reference: `${kind}/保存資料`,
  }));
  return {
    service,
    hr,
    self,
    foreign,
    actor,
    employee,
    tenant,
    audits,
    keys,
    input,
    entries,
    fail: () => {
      fail = true;
    },
  };
}
describe("労働条件明示と保存台帳の業務", () => {
  it("共通監査の最初のページに対象記録がなくても後続ページの保全を見失わない", async () => {
    const f = fixture();
    for (let i = 0; i < 205; i++) {
      const record = P.auditRecordFromEvent(f.tenant, f.hr.userId, {
        type: P.AuditAction.of("employee.rename"),
        subject: P.AuditSubject.ref("employee", f.employee.id),
        occurredAt: P.Timestamp.of(now),
        data: P.AuditData.of({ sequence: i }),
      });
      f.audits.push({ ...record, id: P.AuditRecordId.of(i + 1), seal: null });
    }
    const hold = await f.service.setLegalHold(f.hr, {
      employeeId: f.employee.id.value,
      reason: "監査後続の記録保全",
      reference: "保全資料番号",
      idempotencyKey: uid(),
    });
    expect((await f.service.retention(f.hr, f.input)).activeHolds.map((r) => r.recordId)).toEqual([hold.recordId]);
  });
  it("記入用ひな形に2024改正・有期短時間の項目を示し、完成や交付と誤認させない", async () => {
    const f = fixture(),
      template = await f.service.template(f.hr, { employeeId: f.employee.id.value, fixedTerm: true, partTime: true });
    expect(template.status).toBe("draft_requires_review");
    expect(template.legallyCertified).toBe(false);
    expect(template.text).toContain("変更範囲");
    expect(template.text).toContain("更新回数上限");
    expect(template.text).toContain("無期転換");
    expect(template.text).toContain("相談窓口");
    expect(template.sections.every((s) => s.value === "")).toBe(true);
    expect(f.audits).toHaveLength(0);
  });
  it("本人の受領と担当者の書面受領申告を区別し本人を偽装できない", async () => {
    const f = fixture(),
      delivery = await f.service.recordDelivery(f.hr, f.input);
    const receipt = {
      employeeId: f.employee.id.value,
      deliveryId: delivery.recordId,
      receivedOn: on,
      kind: "employee_self" as const,
      reference: "本人が文書を確認",
      idempotencyKey: uid(),
    };
    await expect(f.service.acknowledgeDelivery(f.hr, receipt)).rejects.toMatchObject({
      code: "employee_self_required",
    });
    const self = await f.service.acknowledgeDelivery(f.self, receipt);
    expect(self.recordedBy).toBe(f.self.userId.value);
    expect(self.data).toMatchObject({ acknowledgmentKind: "employee_self" });
    const operator = await f.service.acknowledgeDelivery(f.hr, {
      ...receipt,
      kind: "paper_operator_report",
      reference: "書面受領書の保管番号",
      idempotencyKey: uid(),
    });
    expect(operator.data).toMatchObject({ acknowledgmentKind: "paper_operator_report" });
    expect(await f.service.disclosures(f.self, f.input)).toHaveLength(3);
    expect(f.audits[0]!.data.value.auditRequestId).toBe(f.hr.auditContext!.requestId);
  });
  it("電子交付は外部で確認した希望資料と印刷可能性を要求する", async () => {
    const f = fixture(),
      input = { ...f.input, method: "electronic" as const };
    await expect(f.service.recordDelivery(f.hr, input)).rejects.toMatchObject({
      code: "electronic_delivery_evidence_required",
    });
    await expect(
      f.service.recordDelivery(f.hr, { ...input, electronicWishReference: "希望資料" }),
    ).rejects.toMatchObject({ code: "electronic_delivery_evidence_required" });
    const delivery = await f.service.recordDelivery(f.hr, {
      ...input,
      electronicWishReference: "本人の電子交付希望書",
      printable: true,
    });
    expect(delivery.data).toMatchObject({ electronicWishReference: "本人の電子交付希望書", printable: true });
    await expect(
      f.service.acknowledgeDelivery(f.hr, {
        employeeId: f.employee.id.value,
        deliveryId: delivery.recordId,
        receivedOn: on,
        kind: "paper_operator_report",
        reference: "代理申告",
        idempotencyKey: uid(),
      }),
    ).rejects.toMatchObject({ code: "paper_receipt_required" });
  });
  it("同一交付の同時再送は一件で、別内容と保存失敗では追加しない", async () => {
    const f = fixture(),
      records = await Promise.all([f.service.recordDelivery(f.hr, f.input), f.service.recordDelivery(f.hr, f.input)]);
    expect(records[0]).toEqual(records[1]);
    expect(f.audits).toHaveLength(1);
    expect(f.keys.size).toBe(1);
    await expect(f.service.recordDelivery(f.hr, { ...f.input, documentHash: "b".repeat(64) })).rejects.toMatchObject({
      code: "idempotency_key_reused",
    });
    f.fail();
    await expect(f.service.recordDelivery(f.hr, { ...f.input, idempotencyKey: uid() })).rejects.toThrow(
      "storage_failure",
    );
    expect(f.audits).toHaveLength(1);
    expect(f.keys.size).toBe(1);
  });
  it("保存起算と5年期限を算定し、hold追加解除の履歴を残して自動消去を許可しない", async () => {
    const f = fixture();
    expect((await f.service.retention(f.hr, f.input)).inventoryId).toBeNull();
    await f.service.recordInventory(f.hr, {
      employeeId: f.employee.id.value,
      entries: f.entries,
      idempotencyKey: uid(),
    });
    const hold = await f.service.setLegalHold(f.hr, {
      employeeId: f.employee.id.value,
      reason: "労務照会の記録保全",
      reference: "照会番号1",
      idempotencyKey: uid(),
    });
    const held = await f.service.retention(f.hr, f.input);
    expect(held.activeHolds).toHaveLength(1);
    expect(held.entries.find((r) => r.kind === "worker_register")).toMatchObject({
      origin: on,
      erasableOn: "2031-04-02",
    });
    expect(held.entries.find((r) => r.kind === "attendance")).toMatchObject({
      origin: "2026-04-25",
      erasableOn: "2031-04-26",
    });
    expect(held.executionAuthorized).toBe(false);
    expect(held.automation).toBe("no_erasure");
    const release = {
      employeeId: f.employee.id.value,
      holdId: hold.recordId,
      reason: "照会解決後の保全解除",
      reference: "解除決裁1",
      idempotencyKey: uid(),
    };
    await f.service.releaseLegalHold(f.hr, release);
    expect((await f.service.retention(f.hr, f.input)).activeHolds).toHaveLength(0);
    expect((await f.service.retention(f.hr, f.input)).history).toHaveLength(3);
    await expect(f.service.releaseLegalHold(f.hr, { ...release, idempotencyKey: uid() })).rejects.toMatchObject({
      code: "legal_hold_already_released",
    });
  });
  it("不完全棚卸し・別従業員の保全解除・未来交付・交付前受領を拒否する", async () => {
    const f = fixture();
    await expect(
      f.service.recordInventory(f.hr, {
        employeeId: f.employee.id.value,
        entries: f.entries.slice(1),
        idempotencyKey: uid(),
      }),
    ).rejects.toMatchObject({ code: "retention_inventory_incomplete" });
    await expect(
      f.service.releaseLegalHold(f.hr, {
        employeeId: f.employee.id.value,
        holdId: uid(),
        reason: "解除",
        reference: "外部保全",
        idempotencyKey: uid(),
      }),
    ).rejects.toMatchObject({ code: "legal_hold_not_found" });
    await expect(f.service.recordDelivery(f.hr, { ...f.input, deliveredOn: "2026-04-03" })).rejects.toMatchObject({
      code: "labor_record_in_future",
    });
    const delivery = await f.service.recordDelivery(f.hr, f.input);
    await expect(
      f.service.acknowledgeDelivery(f.self, {
        employeeId: f.employee.id.value,
        deliveryId: delivery.recordId,
        receivedOn: "2026-03-31",
        kind: "employee_self",
        reference: "受領",
        idempotencyKey: uid(),
      }),
    ).rejects.toMatchObject({ code: "receipt_before_delivery" });
  });
  it("他テナントや従業員が棚卸し・保全・交付を操作できない", async () => {
    const f = fixture();
    await expect(f.service.recordDelivery(f.foreign, f.input)).rejects.toMatchObject({ code: "employee_not_found" });
    await expect(f.service.recordDelivery(f.self, f.input)).rejects.toMatchObject({ code: "forbidden" });
    await expect(f.service.retention(f.self, f.input)).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      f.service.setLegalHold(f.self, {
        employeeId: f.employee.id.value,
        reason: "保全",
        reference: "自分の希望",
        idempotencyKey: uid(),
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
});
