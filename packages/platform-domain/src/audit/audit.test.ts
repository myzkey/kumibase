import { expect, it } from "vitest";

import { AuditAction, AuditData, AuditSubject, TenantId, Timestamp, UserId } from "../shared/values.ts";
import { auditRecordFromEvent } from "./audit.ts";

it("HTTP監査contextはフラットな予約項目に格納し、業務イベントによる上書きを拒否する", () => {
  const tenant = TenantId.of(crypto.randomUUID()),
    user = UserId.of(crypto.randomUUID()),
    requestId = crypto.randomUUID();
  const event = {
    type: AuditAction.of("employee.update"),
    subject: AuditSubject.of(`employee:${crypto.randomUUID()}`),
    occurredAt: Timestamp.of(100),
    data: AuditData.of({ version: 2 }),
  };
  expect(
    auditRecordFromEvent(tenant, user, event, { requestId, ip: "127.0.0.1", delegatedBy: user }).data.value,
  ).toEqual({ version: 2, auditRequestId: requestId, auditIp: "127.0.0.1", auditDelegatedBy: user.value });
  expect(() =>
    auditRecordFromEvent(
      tenant,
      user,
      { ...event, data: AuditData.of({ auditRequestId: "forged" }) },
      { requestId, ip: null },
    ),
  ).toThrow("reserved_audit_context_key");
});
