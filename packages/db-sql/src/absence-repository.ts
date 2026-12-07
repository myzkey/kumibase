import {
  flexAbsenceTreatment,
  AbsenceRecord,
  AbsenceRecordId,
  type AbsenceRepository,
  type AttendanceTreatment,
} from "@kumibase/attendance-domain";
import { CalendarDate, EmployeeId, UserId } from "@kumibase/platform-domain";

import { insert, read, type RepositoryContext } from "./repository-context.ts";
import { json, object, str, numOrNull, ts, tsOrNull, RowShapeError } from "./row.ts";

export function absenceRepository(c: RepositoryContext): AbsenceRepository {
  return {
    async listByEmployee(t, e) {
      const rows = await read(
        c,
        t,
        "SELECT * FROM absence_records WHERE tenant_id = ? AND employee_id = ? ORDER BY start_date,id",
        [e.value],
      );
      return rows.map((r) => {
        const policy = object(json(r, "policy")),
          treatment = str(policy, "attendanceTreatment"),
          unit = str(r, "unit");
        if (
          !["deemed", "exclude", "ordinary_absence"].includes(treatment) ||
          typeof policy.paid !== "boolean" ||
          (unit !== "day" && unit !== "hours")
        )
          throw new RowShapeError("invalid absence policy");
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 列挙値の所属を直前で検査済み。
        const attendanceTreatment = treatment as AttendanceTreatment;
        return AbsenceRecord.reconstitute({
          id: AbsenceRecordId.of(str(r, "id")),
          tenantId: t,
          employeeId: EmployeeId.of(str(r, "employee_id")),
          start: CalendarDate.of(str(r, "start_date")),
          end: CalendarDate.of(str(r, "end_date")),
          unit,
          secondsPerDay: numOrNull(r, "seconds_per_day"),
          policy: {
            kind: str(policy, "kind"),
            contractTreatment: policy.contractTreatment == null ? null : flexAbsenceTreatment(policy.contractTreatment),
            attendanceTreatment,
            paid: policy.paid,
            reference: str(policy, "reference"),
            effectiveFrom: CalendarDate.of(str(policy, "effectiveFrom")),
            effectiveTo: policy.effectiveTo === null ? null : CalendarDate.of(str(policy, "effectiveTo")),
          },
          reviewedBy: UserId.of(str(r, "reviewed_by")),
          reviewedAt: ts(r, "reviewed_at"),
          cancelledAt: tsOrNull(r, "cancelled_at"),
        });
      });
    },
    add(r) {
      insert(c, r.tenantId, "absence_records", {
        id: r.id.value,
        tenant_id: r.tenantId.value,
        employee_id: r.employeeId.value,
        start_date: r.start.value,
        end_date: r.end.value,
        unit: r.unit,
        seconds_per_day: r.secondsPerDay,
        policy: JSON.stringify({
          ...r.policy,
          effectiveFrom: r.policy.effectiveFrom.value,
          effectiveTo: r.policy.effectiveTo?.value ?? null,
        }),
        reviewed_by: r.reviewedBy.value,
        reviewed_at: r.reviewedAt.value,
        cancelled_at: r.cancelledAt?.value ?? null,
      });
    },
    saveCancellation(r) {
      if (!r.cancelledAt) throw new Error("absence cancellation required");
      c.stage(
        r.tenantId,
        "UPDATE absence_records SET cancelled_at = ? WHERE tenant_id = ? AND id = ? AND cancelled_at IS NULL",
        [r.cancelledAt.value, r.tenantId.value, r.id.value],
        1,
      );
    },
  };
}
