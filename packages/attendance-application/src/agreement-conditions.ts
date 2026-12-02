import type { AgreementConditions } from "@kumibase/attendance-compliance";
import * as A from "@kumibase/attendance-domain";
import { eachDate } from "@kumibase/datetime";
import type { Actor } from "@kumibase/platform-application";
import { requireVersion } from "@kumibase/platform-application";
import * as P from "@kumibase/platform-domain";

import type { AttendanceDeps } from "./attendance.ts";

export function createAgreementConditionsService(deps: AttendanceDeps) {
  const load = async (actor: Actor, agreementId: string) => {
    actor.membership.authorize("agreement.manage");
    const tx = deps.uow.begin();
    const agreement = await tx.overtimeAgreements.findById(actor.membership.tenantId, A.Agreement36Id.of(agreementId));
    if (!agreement) throw new P.NotFoundError("overtime_agreement_not_found");
    return { tx, agreement };
  };
  return {
    async get(actor: Actor, agreementId: string) {
      const { tx, agreement } = await load(actor, agreementId);
      const history = await tx.agreementConditions.history(actor.membership.tenantId, agreement.id);
      return {
        agreementId: agreement.id.value,
        current: history.at(-1)?.toJSON() ?? null,
        history: history.map((record) => record.toJSON()),
      };
    },
    async save(
      actor: Actor,
      agreementId: string,
      input: {
        expectedVersion: number | null;
        conditions: AgreementConditions;
        reference: string;
        reason: string;
      },
    ) {
      const { tx, agreement } = await load(actor, agreementId);
      const t = actor.membership.tenantId;
      const revision = await tx.revision.read(t);
      if (!agreement.filedOn) throw new P.ConflictError("agreement_not_filed");
      const latest = await tx.agreementConditions.latest(t, agreement.id);
      requireVersion(latest?.version.value, input.expectedVersion);
      const record = A.AgreementConditionsRecord.create({
        tenantId: t,
        agreementId: agreement.id,
        version: latest?.version.next() ?? P.Version.initial(),
        conditions: input.conditions,
        reference: input.reference,
        reason: input.reason,
        recordedAt: P.Timestamp.of(deps.clock.now()),
        recordedBy: actor.userId,
      });
      if (record.conditions.specialDailyOvertimeSeconds !== null && !agreement.limits.special)
        throw new P.ValidationError("agreement_special_daily_requires_clause");
      for (const employeeId of record.conditions.employeeIds ?? []) {
        if (!(await tx.employees.findById(t, P.EmployeeId.of(employeeId))))
          throw new P.NotFoundError("employee_not_found");
      }
      // 既に確定した入力条件は書き換えない。変更と同時の締めは世代CASでも保護する。
      const rule = await tx.workRules.findByWorkplace(t, agreement.workplaceId);
      const months = new Set<string>();
      for (const date of eachDate(agreement.periodStart.value, agreement.periodEnd.plusDays(-1).value)) {
        const month = rule?.payrollMonthOf(P.CalendarDate.of(date));
        if (!month || months.has(month.value)) continue;
        months.add(month.value);
        const closing = await tx.closingPeriods.find(t, agreement.workplaceId, month);
        if (closing?.isClosed) throw new P.ConflictError("agreement_conditions_closed_period");
        if (closing) tx.closingPeriods.guardOpen(closing);
      }
      tx.agreementConditions.add(record);
      const digest = [
        ...new Uint8Array(
          await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(record.toJSON()))),
        ),
      ]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
      tx.audit.append(
        P.auditRecordFromEvent(
          t,
          actor.userId,
          {
            type: P.AuditAction.of("overtime_agreement.conditions"),
            subject: P.AuditSubject.ref("overtime_agreement", agreement.id),
            occurredAt: record.recordedAt,
            data: P.AuditData.of({ conditionsVersion: record.version.value, recordHash: digest }),
          },
          actor.auditContext,
        ),
      );
      tx.revision.expect(t, revision);
      await tx.commit();
      return record.toJSON();
    },
  };
}
