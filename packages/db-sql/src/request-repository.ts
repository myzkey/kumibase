import * as A from "@kumibase/attendance-domain";
import type { AttendanceRequestRepository, RequestDecision } from "@kumibase/attendance-domain";
import { CalendarDate, EmployeeId, TenantId, UserId, Version } from "@kumibase/platform-domain";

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
import { num, numOrNull, str, strOrNull, ts, tsOrNull } from "./row.ts";

const decisionRows = (r: A.AttendanceRequest): Values[] =>
  r.decisions.map((d) => ({
    tenant_id: r.tenantId.value,
    request_id: r.id.value,
    step: d.step,
    decided_by: d.decidedBy.value,
    decision: d.decision.value,
    comment: d.comment?.value ?? null,
    decided_at: d.decidedAt.value,
  }));
const base = (r: A.AttendanceRequest): Values => ({
  id: r.id.value,
  tenant_id: r.tenantId.value,
  employee_id: r.employeeId.value,
  requested_by: r.requestedBy.value,
  type: r.payload.type.value,
  date: r.payload.date.value,
  leave_unit: r.payload.leave?.unit.value ?? null,
  leave_hours: r.payload.leave?.hours?.value ?? null,
  reason: r.reason?.value ?? null,
  status: r.status.value,
  required_steps: r.requiredSteps.value,
  version: r.version.value,
  created_at: r.createdAt.value,
  updated_at: r.updatedAt.value,
});
// 子同士の直積を ID でまとめる。1 SELECT にしてヘッダーの版と子の読取りを揃える。
const SELECT =
  "SELECT r.*, c.seq AS correction_seq, c.target_id, c.kind AS correction_kind, c.at AS correction_at, d.step, d.decided_by, d.decision, d.comment, d.decided_at FROM requests r LEFT JOIN request_corrections c ON c.tenant_id = r.tenant_id AND c.request_id = r.id LEFT JOIN request_decisions d ON d.tenant_id = r.tenant_id AND d.request_id = r.id WHERE r.tenant_id = ?";
function toRequest(rows: Row[]): A.AttendanceRequest {
  const r = rows[0]!;
  const date = CalendarDate.of(str(r, "date"));
  const corrections = new Map<number, A.PunchCorrectionItem>();
  const decisions = new Map<number, RequestDecision>();
  for (const v of rows) {
    const seq = numOrNull(v, "correction_seq");
    if (seq !== null) {
      const target = strOrNull(v, "target_id");
      corrections.set(seq, {
        target: target === null ? null : A.PunchEventId.of(target),
        kind: A.PunchKind.of(str(v, "correction_kind")),
        at: tsOrNull(v, "correction_at"),
      });
    }
    const step = numOrNull(v, "step");
    if (step !== null) {
      const comment = strOrNull(v, "comment");
      decisions.set(step, {
        step,
        decidedBy: UserId.of(str(v, "decided_by")),
        decision: A.Decision.of(str(v, "decision")),
        comment: comment === null ? null : A.Comment.of(comment),
        decidedAt: ts(v, "decided_at"),
      });
    }
  }
  const type = A.RequestType.of(str(r, "type")),
    hours = numOrNull(r, "leave_hours"),
    reason = strOrNull(r, "reason");
  const payload =
    type.value === "punch_correction"
      ? A.RequestPayload.punchCorrection(
          date,
          [...corrections].toSorted(([a], [b]) => a - b).map(([, v]) => v),
        )
      : type.value === "leave"
        ? A.RequestPayload.leave(
            date,
            A.LeaveUnit.of(str(r, "leave_unit")),
            hours === null ? null : A.LeaveHours.of(hours),
          )
        : A.RequestPayload.breakWaiver(date);
  const result = A.AttendanceRequest.reconstitute({
    id: A.AttendanceRequestId.of(str(r, "id")),
    tenantId: TenantId.of(str(r, "tenant_id")),
    employeeId: EmployeeId.of(str(r, "employee_id")),
    requestedBy: UserId.of(str(r, "requested_by")),
    payload,
    reason: reason === null ? null : A.Reason.of(reason),
    requiredSteps: A.ApprovalSteps.of(num(r, "required_steps")),
    status: A.RequestStatus.of(str(r, "status")),
    decisions: [...decisions.values()].toSorted((a, b) => a.step - b.step),
    version: Version.of(num(r, "version")),
    createdAt: ts(r, "created_at"),
    updatedAt: ts(r, "updated_at"),
  });
  return remember(result, decisionRows(result));
}
export function requestRepository(c: RepositoryContext): AttendanceRequestRepository {
  const list = async (t: TenantId, where: string, params: readonly string[]) => {
    const rows = await read(c, t, `${SELECT}${where} ORDER BY r.created_at, r.id, d.step, c.seq`, params);
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      const id = str(r, "id");
      const g = groups.get(id) ?? [];
      g.push(r);
      groups.set(id, g);
    }
    return [...groups.values()].map(toRequest);
  };
  return {
    async findById(t, id) {
      return (await list(t, " AND r.id = ?", [id.value]))[0] ?? null;
    },
    listByEmployee(t, id) {
      return list(t, " AND r.employee_id = ?", [id.value]);
    },
    listPending(t) {
      return list(t, " AND r.status = 'pending'", []);
    },
    add(r) {
      insert(c, r.tenantId, "requests", base(r));
      r.payload.corrections.forEach((item, i) =>
        insert(c, r.tenantId, "request_corrections", {
          tenant_id: r.tenantId.value,
          request_id: r.id.value,
          seq: i + 1,
          target_id: item.target?.value ?? null,
          kind: item.kind.value,
          at: item.at?.value ?? null,
        }),
      );
      for (const d of decisionRows(r)) insert(c, r.tenantId, "request_decisions", d);
    },
    update(r) {
      const rows = additions(r, decisionRows(r));
      updateVersion(c, r.tenantId, "requests", { id: r.id.value, status: "pending" }, r.version, {
        status: r.status.value,
        updated_at: r.updatedAt.value,
      });
      for (const d of rows) insert(c, r.tenantId, "request_decisions", d);
    },
  };
}
