import type { Actor, Clock, IdGenerator, UnitOfWork } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

type LaborUnitOfWork = Pick<UnitOfWork, "employees" | "revision" | "idempotency" | "commit"> & {
  audit: Pick<P.AuditRepository, "append" | "listPage">;
};
export type LaborRecordsDeps = {
  uow: { begin(): LaborUnitOfWork };
  clock: Clock;
  ids: IdGenerator;
  retentionPolicy: P.RecordRetentionPolicy;
};
export type InventoryEntry = {
  kind: P.RetainedRecordKind;
  lastEntry: string | null;
  paymentDue: string | null;
  reference: string;
};
export type LaborRecordData =
  | {
      kind: "delivery";
      documentReference: string;
      documentHash: string;
      deliveredOn: string;
      method: "paper" | "electronic";
      electronicWishReference: string | null;
      printable: boolean;
    }
  | {
      kind: "receipt";
      deliveryId: string;
      receivedOn: string;
      acknowledgmentKind: "employee_self" | "paper_operator_report";
      reference: string;
    }
  | { kind: "inventory"; entries: InventoryEntry[]; verification: "operator_report" }
  | { kind: "hold"; reason: string; reference: string }
  | { kind: "release"; holdId: string; reason: string; reference: string };
export type LaborRecord = {
  recordId: string;
  employeeId: string;
  recordedAt: number;
  recordedBy: string;
  data: LaborRecordData;
};
const object = (raw: unknown): Record<string, unknown> => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new P.ValidationError("invalid_labor_record");
  return Object.fromEntries(Object.entries(raw));
};
const str = (raw: Record<string, unknown>, key: string): string => {
  const value = raw[key];
  if (typeof value !== "string") throw new P.ValidationError("invalid_labor_record");
  return value;
};
const reference = (value: string) => P.requireText(value, "labor_record_reference", 500);
const reason = (value: string) => P.requireText(value, "labor_record_reason", 500);
const optionalDate = (value: unknown): string | null => {
  if (value === null) return null;
  if (typeof value !== "string") throw new P.ValidationError("invalid_labor_record_date");
  return P.CalendarDate.of(value).value;
};
function inventoryEntries(raw: unknown): InventoryEntry[] {
  if (!Array.isArray(raw) || raw.length !== P.RETAINED_RECORD_KINDS.length)
    throw new P.ValidationError("retention_inventory_incomplete");
  const rows = raw.map((entry: unknown) => {
    const value = object(entry);
    return {
      kind: P.requireOneOf(P.RETAINED_RECORD_KINDS, str(value, "kind"), "retained_record_kind"),
      lastEntry: optionalDate(value.lastEntry),
      paymentDue: optionalDate(value.paymentDue),
      reference: reference(str(value, "reference")),
    };
  });
  if (
    new Set(rows.map((r) => r.kind)).size !== P.RETAINED_RECORD_KINDS.length ||
    rows.some((r) => r.kind !== "worker_register" && r.lastEntry === null)
  )
    throw new P.ValidationError("retention_inventory_incomplete");
  return rows;
}
function parseRecord(raw: unknown): LaborRecord {
  const r = object(raw),
    value = object(r.data);
  let data: LaborRecordData;
  switch (value.kind) {
    case "delivery":
      if (typeof value.printable !== "boolean") throw new P.ValidationError("invalid_labor_record");
      data = {
        kind: "delivery",
        documentReference: reference(str(value, "documentReference")),
        documentHash: P.Sha256Hex.of(str(value, "documentHash")).value,
        deliveredOn: P.CalendarDate.of(str(value, "deliveredOn")).value,
        method: P.requireOneOf(["paper", "electronic"] as const, str(value, "method"), "delivery_method"),
        electronicWishReference:
          value.electronicWishReference === null ? null : reference(str(value, "electronicWishReference")),
        printable: value.printable,
      };
      break;
    case "receipt":
      data = {
        kind: "receipt",
        deliveryId: P.requireUuid(str(value, "deliveryId"), "delivery_id"),
        receivedOn: P.CalendarDate.of(str(value, "receivedOn")).value,
        acknowledgmentKind: P.requireOneOf(
          ["employee_self", "paper_operator_report"] as const,
          str(value, "acknowledgmentKind"),
          "acknowledgment_kind",
        ),
        reference: reference(str(value, "reference")),
      };
      break;
    case "inventory":
      if (value.verification !== "operator_report") throw new P.ValidationError("invalid_labor_record");
      data = { kind: "inventory", entries: inventoryEntries(value.entries), verification: "operator_report" };
      break;
    case "hold":
      data = { kind: "hold", reason: reason(str(value, "reason")), reference: reference(str(value, "reference")) };
      break;
    case "release":
      data = {
        kind: "release",
        holdId: P.requireUuid(str(value, "holdId"), "hold_id"),
        reason: reason(str(value, "reason")),
        reference: reference(str(value, "reference")),
      };
      break;
    default:
      throw new P.ValidationError("invalid_labor_record");
  }
  if (typeof r.recordedAt !== "number") throw new P.ValidationError("invalid_labor_record");
  return {
    recordId: P.requireUuid(str(r, "recordId"), "labor_record_id"),
    employeeId: P.EmployeeId.of(str(r, "employeeId")).value,
    recordedAt: P.Timestamp.of(r.recordedAt).value,
    recordedBy: P.UserId.of(str(r, "recordedBy")).value,
    data,
  };
}
const hash = async (value: string) =>
  P.Sha256Hex.of(
    [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join(""),
  );
const source = "https://www.check-roudou.mhlw.go.jp/qa/roudousya/koyou/q1.html";

/** External-document evidence and conservative retention inventory. No delivery transport or erasure. */
export function createLaborRecords(deps: LaborRecordsDeps) {
  const employee = async (tx: LaborUnitOfWork, actor: Actor, id: string) => {
    const e = await tx.employees.findById(actor.membership.tenantId, P.EmployeeId.of(id));
    if (!e) throw new P.NotFoundError("employee_not_found");
    return e;
  };
  const all = async (tx: LaborUnitOfWork, actor: Actor, e: P.Employee): Promise<LaborRecord[]> => {
    let after = 0;
    const records: LaborRecord[] = [];
    for (;;) {
      const page = await tx.audit.listPage(actor.membership.tenantId, after, 200);
      for (const item of page) {
        if (
          item.action.value.startsWith("labor_record.") &&
          item.subject.value === P.AuditSubject.ref("employee", e.id).value
        ) {
          const stored = item.data.value;
          if (typeof stored.payload !== "string") throw new P.ValidationError("invalid_labor_record");
          const row = parseRecord({ ...stored, data: JSON.parse(stored.payload) });
          if (row.employeeId !== e.id.value) throw new P.ValidationError("labor_record_subject_mismatch");
          records.push(row);
        }
      }
      if (page.length < 200) return records;
      after = page.at(-1)!.id.value;
    }
  };
  const date = (value: string) => {
    const d = P.CalendarDate.of(value);
    const today = new Date(deps.clock.now() * 1000 + 9 * 3600 * 1000).toISOString().slice(0, 10);
    if (d.isAfter(P.CalendarDate.of(today))) throw new P.ValidationError("labor_record_in_future");
    return d.value;
  };
  const write = async (
    actor: Actor,
    employeeId: string,
    idempotencyKey: string,
    data: LaborRecordData,
    validate: (e: P.Employee, rows: LaborRecord[]) => void = () => {},
  ): Promise<LaborRecord> => {
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(idempotencyKey)) throw new P.ValidationError("invalid_idempotency_key");
    const t = actor.membership.tenantId,
      key = `labor-record:${(await hash(idempotencyKey)).value}`,
      requestHash = await hash(JSON.stringify({ employeeId, data }));
    const replay = async (tx: LaborUnitOfWork) => {
      const prior = await tx.idempotency.find(t, actor.userId, key);
      if (!prior) return null;
      if (!prior.requestHash.equals(requestHash)) throw new P.ConflictError("idempotency_key_reused");
      return parseRecord(JSON.parse(prior.response));
    };
    for (let attempt = 0; attempt < 3; attempt++) {
      const tx = deps.uow.begin(),
        e = await employee(tx, actor, employeeId),
        prior = await replay(tx);
      if (prior) return prior;
      const revision = await tx.revision.read(t),
        rows = await all(tx, actor, e);
      validate(e, rows);
      const now = P.Timestamp.of(deps.clock.now()),
        record: LaborRecord = {
          recordId: P.requireUuid(deps.ids.next(), "labor_record_id"),
          employeeId: e.id.value,
          recordedAt: now.value,
          recordedBy: actor.userId.value,
          data,
        };
      tx.audit.append(
        P.auditRecordFromEvent(
          t,
          actor.userId,
          {
            type: P.AuditAction.of(`labor_record.${data.kind}`),
            subject: P.AuditSubject.ref("employee", e.id),
            occurredAt: now,
            data: P.AuditData.of({
              schemaVersion: 1,
              recordId: record.recordId,
              employeeId: record.employeeId,
              recordedAt: record.recordedAt,
              recordedBy: record.recordedBy,
              payload: JSON.stringify(record.data),
            }),
          },
          actor.auditContext,
        ),
      );
      tx.idempotency.add(t, {
        key,
        userId: actor.userId,
        requestHash,
        response: JSON.stringify(record),
        createdAt: now,
      });
      tx.revision.expect(t, revision);
      try {
        await tx.commit();
        return record;
      } catch (error) {
        if (!(error instanceof P.ConflictError) || error.code !== "conflict") throw error;
        const winner = await replay(deps.uow.begin());
        if (winner) return winner;
        if (attempt === 2) throw error;
      }
    }
    throw new P.ConflictError("labor_record_conflict");
  };
  const manage = (actor: Actor) => actor.membership.authorize("personnel.manage");
  return {
    async template(actor: Actor, input: { employeeId: string; fixedTerm: boolean; partTime: boolean }) {
      manage(actor);
      const e = await employee(deps.uow.begin(), actor, input.employeeId);
      const sections = [
        "契約期間",
        "就業場所（雇入れ直後・変更範囲）",
        "業務内容（雇入れ直後・変更範囲）",
        "始終業・休憩・時間外労働・交替勤務",
        "休日・休暇",
        "賃金の決定・計算・支払方法・締切日・支払日・昇給",
        "退職・解雇事由",
        "定めがある場合：退職手当・臨時賃金/賞与・費用負担・安全衛生・職業訓練・災害補償/傷病扶助・表彰制裁・休職",
      ];
      if (input.fixedTerm)
        sections.push(
          "更新の有無・判断基準・通算期間/更新回数上限",
          "更新上限の新設/短縮時の事前説明記録",
          "無期転換申込権が生じる更新：申込機会・無期転換後の条件",
        );
      if (input.partTime || input.fixedTerm) sections.push("昇給・賞与・退職手当の有無、雇用管理の相談窓口");
      return {
        employeeId: e.id.value,
        title: "労働条件通知書の作成用ひな形",
        status: "draft_requires_review" as const,
        legallyCertified: false as const,
        source,
        sourceCheckedOn: "2026-12-01",
        sections: sections.map((label) => ({ label, value: "" })),
        text: `労働条件通知書（作成用ひな形）\n${sections.map((label) => `${label}：［要記入］`).join("\n")}\n個別契約・就業規則との照合と権限者の確認後、本人へ交付してください。派遣等の追加事項は別途確認してください。`,
      };
    },
    async recordDelivery(
      actor: Actor,
      input: {
        employeeId: string;
        documentReference: string;
        documentHash: string;
        deliveredOn: string;
        method: "paper" | "electronic";
        electronicWishReference?: string | null;
        printable?: boolean;
        idempotencyKey: string;
      },
    ) {
      manage(actor);
      const method = P.requireOneOf(["paper", "electronic"] as const, input.method, "delivery_method"),
        wish = input.electronicWishReference ? reference(input.electronicWishReference) : null;
      if (method === "electronic" && (!wish || input.printable !== true))
        throw new P.ValidationError("electronic_delivery_evidence_required");
      return write(actor, input.employeeId, input.idempotencyKey, {
        kind: "delivery",
        documentReference: reference(input.documentReference),
        documentHash: P.Sha256Hex.of(input.documentHash).value,
        deliveredOn: date(input.deliveredOn),
        method,
        electronicWishReference: wish,
        printable: input.printable ?? false,
      });
    },
    async acknowledgeDelivery(
      actor: Actor,
      input: {
        employeeId: string;
        deliveryId: string;
        receivedOn: string;
        kind: "employee_self" | "paper_operator_report";
        reference: string;
        idempotencyKey: string;
      },
    ) {
      const kind = P.requireOneOf(
        ["employee_self", "paper_operator_report"] as const,
        input.kind,
        "acknowledgment_kind",
      );
      if (kind === "employee_self") {
        if (actor.membership.employeeId?.value !== input.employeeId)
          throw new P.ForbiddenError("employee_self_required");
        actor.membership.authorize("attendance.view", { employeeId: P.EmployeeId.of(input.employeeId) });
      } else manage(actor);
      const receivedOn = date(input.receivedOn),
        deliveryId = P.requireUuid(input.deliveryId, "delivery_id");
      return write(
        actor,
        input.employeeId,
        input.idempotencyKey,
        { kind: "receipt", deliveryId, receivedOn, acknowledgmentKind: kind, reference: reference(input.reference) },
        (_e, rows) => {
          const delivery = rows.find((r) => r.recordId === deliveryId);
          if (delivery?.data.kind !== "delivery") throw new P.NotFoundError("delivery_not_found");
          if (receivedOn < delivery.data.deliveredOn) throw new P.ValidationError("receipt_before_delivery");
          if (kind === "paper_operator_report" && delivery.data.method !== "paper")
            throw new P.ValidationError("paper_receipt_required");
        },
      );
    },
    async disclosures(actor: Actor, input: { employeeId: string }) {
      const tx = deps.uow.begin(),
        e = await employee(tx, actor, input.employeeId);
      if (actor.membership.employeeId?.equals(e.id))
        actor.membership.authorize("attendance.view", { employeeId: e.id });
      else actor.membership.authorize("personnel.view");
      return (await all(tx, actor, e)).filter((r) => r.data.kind === "delivery" || r.data.kind === "receipt");
    },
    async recordInventory(
      actor: Actor,
      input: { employeeId: string; entries: InventoryEntry[]; idempotencyKey: string },
    ) {
      manage(actor);
      return write(actor, input.employeeId, input.idempotencyKey, {
        kind: "inventory",
        entries: inventoryEntries(input.entries),
        verification: "operator_report",
      });
    },
    async setLegalHold(
      actor: Actor,
      input: { employeeId: string; reason: string; reference: string; idempotencyKey: string },
    ) {
      manage(actor);
      return write(actor, input.employeeId, input.idempotencyKey, {
        kind: "hold",
        reason: reason(input.reason),
        reference: reference(input.reference),
      });
    },
    async releaseLegalHold(
      actor: Actor,
      input: { employeeId: string; holdId: string; reason: string; reference: string; idempotencyKey: string },
    ) {
      manage(actor);
      const holdId = P.requireUuid(input.holdId, "hold_id");
      return write(
        actor,
        input.employeeId,
        input.idempotencyKey,
        { kind: "release", holdId, reason: reason(input.reason), reference: reference(input.reference) },
        (_e, rows) => {
          if (!rows.some((r) => r.recordId === holdId && r.data.kind === "hold"))
            throw new P.NotFoundError("legal_hold_not_found");
          if (rows.some((r) => r.data.kind === "release" && r.data.holdId === holdId))
            throw new P.ConflictError("legal_hold_already_released");
        },
      );
    },
    async retention(actor: Actor, input: { employeeId: string }) {
      actor.membership.authorize("personnel.view");
      const tx = deps.uow.begin(),
        e = await employee(tx, actor, input.employeeId),
        rows = await all(tx, actor, e);
      const holds = rows.filter(
        (r) =>
          r.data.kind === "hold" &&
          !rows.some((release) => release.data.kind === "release" && release.data.holdId === r.recordId),
      );
      const inventory = rows.findLast((r) => r.data.kind === "inventory");
      const entries =
        inventory?.data.kind === "inventory"
          ? inventory.data.entries.map((entry) => {
              const retained =
                entry.kind === "worker_register"
                  ? e.retireDate
                    ? P.RetainedRecord.workerRegister(e)
                    : null
                  : entry.kind === "leave"
                    ? P.RetainedRecord.annualLeave(
                        e,
                        P.CalendarDate.of(entry.lastEntry!),
                        entry.paymentDue ? P.CalendarDate.of(entry.paymentDue) : null,
                      )
                    : P.RetainedRecord.important(
                        entry.kind,
                        e,
                        P.CalendarDate.of(entry.lastEntry!),
                        entry.paymentDue ? P.CalendarDate.of(entry.paymentDue) : null,
                      );
              return {
                ...entry,
                origin: retained?.origin.value ?? null,
                erasableOn: retained ? deps.retentionPolicy.erasableOn(retained.origin).value : null,
              };
            })
          : [];
      return {
        employeeId: e.id.value,
        years: deps.retentionPolicy.years.value,
        inventoryId: inventory?.recordId ?? null,
        inventoryVerification: "operator_report" as const,
        entries,
        activeHolds: holds,
        history: rows.filter((r) => r.data.kind === "hold" || r.data.kind === "release" || r.data.kind === "inventory"),
        executionAuthorized: false as const,
        automation: "no_erasure" as const,
        requiredBeforeAnonymization: [
          "independently_verified_complete_inventory",
          "all_retention_periods_elapsed",
          "no_active_legal_holds",
          "subject_and_tenant_revalidation",
          "same_transaction_revision_check",
        ],
      };
    },
  };
}
