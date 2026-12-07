import { flexPeriodConditions, type FlexPeriodConditionsRepository } from "@kumibase/attendance-domain";
import { WorkplaceId, UserId } from "@kumibase/platform-domain";

import { insert, read, type RepositoryContext } from "./repository-context.ts";
import { json, num, str, ts } from "./row.ts";
export function flexPeriodConditionsRepository(c: RepositoryContext): FlexPeriodConditionsRepository {
  return {
    async find(tenantId, employeeId, workplaceId, month) {
      const [row] = await read(
        c,
        tenantId,
        "SELECT * FROM flex_period_conditions WHERE tenant_id = ? AND employee_id = ? AND workplace_id = ? AND month = ? ORDER BY version DESC LIMIT 1",
        [employeeId.value, workplaceId.value, month],
      );
      if (!row) return null;
      const payload = json(row, "conditions");
      return {
        tenantId,
        employeeId,
        workplaceId,
        month,
        version: num(row, "version"),
        conditions: payload === null ? null : flexPeriodConditions(payload),
        reviewedBy: UserId.of(str(row, "reviewed_by")),
        reviewedAt: ts(row, "reviewed_at"),
      };
    },
    async listLatest(tenantId, employeeId) {
      const rows = await read(
        c,
        tenantId,
        "SELECT p.* FROM flex_period_conditions p WHERE p.tenant_id = ? AND p.employee_id = ? AND NOT EXISTS (SELECT 1 FROM flex_period_conditions newer WHERE newer.tenant_id=p.tenant_id AND newer.employee_id=p.employee_id AND newer.workplace_id=p.workplace_id AND newer.month=p.month AND newer.version>p.version) ORDER BY p.month,p.workplace_id",
        [employeeId.value],
      );
      return rows.map((row) => ({
        tenantId,
        employeeId,
        workplaceId: WorkplaceId.of(str(row, "workplace_id")),
        month: str(row, "month"),
        version: num(row, "version"),
        conditions: json(row, "conditions") === null ? null : flexPeriodConditions(json(row, "conditions")),
        reviewedBy: UserId.of(str(row, "reviewed_by")),
        reviewedAt: ts(row, "reviewed_at"),
      }));
    },
    add(r) {
      insert(c, r.tenantId, "flex_period_conditions", {
        tenant_id: r.tenantId.value,
        employee_id: r.employeeId.value,
        workplace_id: r.workplaceId.value,
        month: r.month,
        version: r.version,
        conditions: JSON.stringify(r.conditions),
        reviewed_by: r.reviewedBy.value,
        reviewed_at: r.reviewedAt.value,
      });
    },
  };
}
