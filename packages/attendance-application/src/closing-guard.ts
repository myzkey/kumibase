import { ClosingPeriod, ClosingPeriodId } from "@kumibase/attendance-domain";
import type { IdGenerator } from "@kumibase/platform-application";
import { type CalendarDate, ConflictError, type TenantId, type WorkplaceId } from "@kumibase/platform-domain";

import type { AttendanceUnitOfWork } from "./ports.ts";

/** 変更と同じ commit で、読取り後の締めとの競合も検出する。 */
export async function guardOpenPeriod(
  tx: AttendanceUnitOfWork,
  tenant: TenantId,
  workplace: WorkplaceId,
  date: CalendarDate,
  ids: IdGenerator,
): Promise<string> {
  const rule = await tx.workRules.findByWorkplace(tenant, workplace),
    month = rule?.payrollMonthOf(date);
  if (!month) throw new ConflictError("work_rule_not_configured");
  let period = await tx.closingPeriods.find(tenant, workplace, month);
  if (!period) {
    period = ClosingPeriod.open({
      id: ClosingPeriodId.of(ids.next()),
      tenantId: tenant,
      workplaceId: workplace,
      month,
    });
    tx.closingPeriods.add(period);
  }
  tx.closingPeriods.guardOpen(period);
  return `${workplace.value}:${month.value}`;
}
