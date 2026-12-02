import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Attendance } from "@kumibase/attendance-application";
import type { Actor, Platform } from "@kumibase/platform-application";
import { ConflictError } from "@kumibase/platform-domain";

import { operationRoutes as r } from "../api/operation-contracts.ts";

export function mountOperationRoutes(
  app: OpenAPIHono,
  deps: {
    attendance: Attendance;
    platform: Platform;
    actor: (request: Request) => Promise<Actor>;
    sealLater: (tenantId: string) => void;
  },
) {
  const ops = () => deps.attendance.operations;
  app.openapi(r.agreementConditionHistory, async (c) =>
    c.json(await deps.attendance.agreementConditions.get(await deps.actor(c.req.raw), c.req.valid("param").id), 200),
  );
  app.openapi(r.saveAgreementConditions, async (c) => {
    const actor = await deps.actor(c.req.raw);
    const result = await deps.attendance.agreementConditions.save(actor, c.req.valid("param").id, c.req.valid("json"));
    deps.sealLater(actor.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.attendanceRequestComparison, async (c) =>
    c.json(await ops().requestComparison(await deps.actor(c.req.raw), c.req.valid("param").id), 200),
  );
  app.openapi(r.approvalCapacity, async (c) =>
    c.json(await ops().approvalCapacity(await deps.actor(c.req.raw), c.req.valid("param").id), 200),
  );
  app.openapi(r.setWorkSystem, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json"),
      result = await deps.attendance.settings.setSystem(a, c.req.valid("param").id, {
        name: b.name,
        effectiveFrom: b.effectiveFrom,
        expectedVersion: b.expectedVersion,
        ...(b.correctionReason ? { correctionReason: b.correctionReason } : {}),
        definition: {
          kind: b.definition.kind,
          schedule: b.definition.schedule ?? null,
          fixedWeekdays: b.definition.fixedWeekdays ?? null,
          flex: b.definition.flex
            ? {
                ...b.definition.flex,
                contractSeconds: b.definition.flex.contractSeconds ?? null,
                standardDaySeconds: b.definition.flex.standardDaySeconds ?? null,
              }
            : null,
        },
      });
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.cancelFutureSetting, async (c) => {
    const a = await deps.actor(c.req.raw),
      result = await deps.attendance.settings.cancelFuture(a, c.req.valid("json"));
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  const labor = () => {
    const service = deps.attendance.laborRecords;
    if (!service) throw new ConflictError("labor_records_not_configured");
    return service;
  };
  app.openapi(r.workplaceSupportedScope, async (c) =>
    c.json(await deps.attendance.supportedScope.state(await deps.actor(c.req.raw), c.req.valid("param").id), 200),
  );
  app.openapi(r.recordSupportedScope, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json"),
      result = await deps.attendance.supportedScope.record(a, {
        workplaceId: c.req.valid("param").id,
        conditions: b.conditions,
        reference: b.reference,
        idempotencyKey: b.idempotencyKey,
        ...(b.revoke !== undefined ? { revoke: b.revoke } : {}),
      });
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.laborDisclosures, async (c) =>
    c.json(await labor().disclosures(await deps.actor(c.req.raw), { employeeId: c.req.valid("param").id }), 200),
  );
  app.openapi(r.laborNoticeTemplate, async (c) => {
    const q = c.req.valid("query");
    return c.json(
      await labor().template(await deps.actor(c.req.raw), {
        employeeId: c.req.valid("param").id,
        fixedTerm: q.fixedTerm === "true",
        partTime: q.partTime === "true",
      }),
      200,
    );
  });
  app.openapi(r.recordLaborDelivery, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json"),
      result = await labor().recordDelivery(a, {
        employeeId: c.req.valid("param").id,
        documentReference: b.documentReference,
        documentHash: b.documentHash,
        deliveredOn: b.deliveredOn,
        method: b.method,
        idempotencyKey: b.idempotencyKey,
        ...(b.electronicWishReference !== undefined ? { electronicWishReference: b.electronicWishReference } : {}),
        ...(b.printable !== undefined ? { printable: b.printable } : {}),
      });
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.acknowledgeLaborDelivery, async (c) => {
    const a = await deps.actor(c.req.raw),
      result = await labor().acknowledgeDelivery(a, { employeeId: c.req.valid("param").id, ...c.req.valid("json") });
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.employeeRetention, async (c) =>
    c.json(await labor().retention(await deps.actor(c.req.raw), { employeeId: c.req.valid("param").id }), 200),
  );
  app.openapi(r.recordRetentionInventory, async (c) => {
    const a = await deps.actor(c.req.raw),
      result = await labor().recordInventory(a, { employeeId: c.req.valid("param").id, ...c.req.valid("json") });
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.setEmployeeLegalHold, async (c) => {
    const a = await deps.actor(c.req.raw),
      result = await labor().setLegalHold(a, { employeeId: c.req.valid("param").id, ...c.req.valid("json") });
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.releaseEmployeeLegalHold, async (c) => {
    const a = await deps.actor(c.req.raw),
      result = await labor().releaseLegalHold(a, { employeeId: c.req.valid("param").id, ...c.req.valid("json") });
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.payrollDiff, async (c) =>
    c.json(await deps.attendance.payrollHandoff.diff(await deps.actor(c.req.raw), c.req.valid("query")), 200),
  );
  app.openapi(r.payrollReceipts, async (c) => {
    const q = c.req.valid("query");
    return c.json(
      await deps.attendance.payrollHandoff.receipts(await deps.actor(c.req.raw), {
        workplaceId: q.workplaceId,
        month: q.month,
        ...(q.after !== undefined ? { after: q.after } : {}),
        ...(q.limit !== undefined ? { limit: q.limit } : {}),
      }),
      200,
    );
  });
  app.openapi(r.acknowledgePayroll, async (c) => {
    const a = await deps.actor(c.req.raw),
      result = await deps.attendance.payrollHandoff.acknowledge(a, c.req.valid("json"));
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.attendanceCompliance, async (c) => {
    const q = c.req.valid("query");
    return c.json(
      await deps.attendance.compliance.evaluate(await deps.actor(c.req.raw), {
        employeeId: c.req.valid("param").id,
        workplaceId: q.workplaceId,
        month: q.month,
        ...(q.laborHistoryReference ? { laborHistoryReference: q.laborHistoryReference } : {}),
      }),
      200,
    );
  });
  app.openapi(r.auditEvents, async (c) => {
    const q = c.req.valid("query");
    return c.json(await deps.platform.audit.events(await deps.actor(c.req.raw), q.after, q.limit), 200);
  });
  app.openapi(r.employeeAbsences, async (c) =>
    c.json(await ops().absences(await deps.actor(c.req.raw), c.req.valid("param").id), 200),
  );
  app.openapi(r.recordEmployeeAbsence, async (c) => {
    const a = await deps.actor(c.req.raw),
      result = await ops().recordAbsence(a, { employeeId: c.req.valid("param").id, ...c.req.valid("json") });
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.cancelEmployeeAbsence, async (c) => {
    const a = await deps.actor(c.req.raw),
      result = await ops().cancelAbsence(a, { employeeId: c.req.valid("param").id, ...c.req.valid("json") });
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });

  app.openapi(r.operationRequests, async (c) =>
    c.json(await ops().requests(await deps.actor(c.req.raw), c.req.valid("query").employeeId), 200),
  );
  app.openapi(r.submitAttendanceRequest, async (c) => {
    const a = await deps.actor(c.req.raw),
      result = await ops().submit(a, c.req.valid("json"));
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.decideAttendanceRequest, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json");
    const result = await ops().decide(a, {
      requestId: c.req.valid("param").id,
      expectedVersion: b.expectedVersion,
      decision: b.decision,
      comment: b.comment ?? null,
    });
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.employeeLeave, async (c) =>
    c.json(
      await ops().leave(await deps.actor(c.req.raw), {
        employeeId: c.req.valid("param").id,
        asOf: c.req.valid("query").asOf,
      }),
      200,
    ),
  );
  app.openapi(r.grantEmployeeLeave, async (c) => {
    const a = await deps.actor(c.req.raw),
      result = await ops().grant(a, { employeeId: c.req.valid("param").id, ...c.req.valid("json") });
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.cancelEmployeeLeave, async (c) => {
    const a = await deps.actor(c.req.raw),
      result = await ops().cancelLeave(a, { usageId: c.req.valid("param").id, ...c.req.valid("json") });
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.operationAgreements, async (c) =>
    c.json(await ops().agreements(await deps.actor(c.req.raw), c.req.valid("query").workplaceId), 200),
  );
  app.openapi(r.saveOvertimeAgreement, async (c) => {
    const a = await deps.actor(c.req.raw),
      result = await ops().saveAgreement(a, c.req.valid("json"));
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.operationClosing, async (c) =>
    c.json(await ops().closing(await deps.actor(c.req.raw), c.req.valid("query")), 200),
  );
  app.openapi(r.closeAttendance, async (c) => {
    const a = await deps.actor(c.req.raw),
      result = await ops().close(a, c.req.valid("json"));
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.reopenAttendance, async (c) => {
    const a = await deps.actor(c.req.raw),
      result = await ops().reopen(a, c.req.valid("json"));
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
  app.openapi(r.payrollFile, async (c) => {
    const actor = await deps.actor(c.req.raw);
    const exported = await ops().payroll(actor, c.req.valid("query"));
    // 給与出力はGETでも監査イベントを追記するため、変更APIと同じく封印する。
    deps.sealLater(actor.membership.tenantId.value);
    return c.json(exported, 200);
  });
  app.openapi(r.attendanceBookFile, async (c) =>
    c.json(
      await ops().attendanceBook(await deps.actor(c.req.raw), {
        employeeId: c.req.valid("param").id,
        ...c.req.valid("query"),
      }),
      200,
    ),
  );
  app.openapi(r.annualLeaveBookFile, async (c) =>
    c.json(
      await ops().annualLeaveBook(await deps.actor(c.req.raw), {
        employeeId: c.req.valid("param").id,
        asOf: c.req.valid("query").asOf,
      }),
      200,
    ),
  );
  app.openapi(r.workerRegisterFile, async (c) =>
    c.json(
      await ops().workerRegister(await deps.actor(c.req.raw), {
        employeeId: c.req.valid("param").id,
        asOf: c.req.valid("query").asOf,
      }),
      200,
    ),
  );
  app.openapi(r.operationMembers, async (c) =>
    c.json(await deps.platform.members.list(await deps.actor(c.req.raw)), 200),
  );
  app.openapi(r.changeOperationMember, async (c) => {
    const a = await deps.actor(c.req.raw),
      b = c.req.valid("json");
    const result = await deps.platform.members.change(a, {
      membershipId: c.req.valid("param").id,
      expectedVersion: b.expectedVersion,
      ...(b.roles ? { roles: b.roles } : {}),
      ...(b.suspend !== undefined ? { suspend: b.suspend } : {}),
      ...(b.employeeId !== undefined ? { employeeId: b.employeeId } : {}),
    });
    deps.sealLater(a.membership.tenantId.value);
    return c.json(result, 200);
  });
}
