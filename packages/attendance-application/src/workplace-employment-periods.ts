import type { Employee, EmploymentHistory, WorkplaceId } from "@kumibase/platform-domain";
export type WorkplaceEmploymentPeriod = { start: string; end: string };
/** Department-only changes do not interrupt a workplace settlement; a later return never joins the old one. */
export function workplaceEmploymentPeriods(
  employee: Employee,
  employment: EmploymentHistory,
  workplaceId: WorkplaceId,
): WorkplaceEmploymentPeriod[] {
  const periods: WorkplaceEmploymentPeriod[] = [];
  for (let index = 0; index < employment.history.entries.length; index++) {
    const entry = employment.history.entries[index]!;
    if (!entry.value.workplaceId.equals(workplaceId)) continue;
    const next = employment.history.entries[index + 1];
    const start = entry.effectiveFrom.isBefore(employee.hireDate) ? employee.hireDate.value : entry.effectiveFrom.value;
    const end = next ? next.effectiveFrom.plusDays(-1).value : (employee.retireDate?.value ?? "9999-12-31");
    const bounded = employee.retireDate && employee.retireDate.value < end ? employee.retireDate.value : end;
    if (start > bounded) continue;
    const prior = periods.at(-1);
    if (prior && prior.end === entry.effectiveFrom.plusDays(-1).value) prior.end = bounded;
    else periods.push({ start, end: bounded });
  }
  return periods;
}
