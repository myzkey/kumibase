import {
  ApiError,
  flexForecastSummary,
  type Employee,
  type FlexForecastSummary,
  type RequestApi,
} from "../../../shared/api/index.ts";

export type ForecastSort =
  | "employee_code"
  | "employee_name"
  | "overtime_desc"
  | "overtime_asc"
  | "shortage_desc"
  | "shortage_asc";
export type ForecastRow = {
  employee: Pick<Employee, "id" | "employeeCode" | "name">;
  summary: FlexForecastSummary | null;
  error: unknown;
};
export type ForecastSelection = { employeeId: string; workplaceId: string; month: string };

/** Limit in-flight calculations; cancelling a filter change also stops queued work. */
export async function loadForecastRows(
  request: RequestApi,
  employees: ForecastRow["employee"][],
  month: string,
  signal: AbortSignal,
  onProgress: (completed: number) => void,
): Promise<ForecastRow[]> {
  const rows: ForecastRow[] = Array.from({ length: employees.length });
  let next = 0,
    completed = 0,
    fatal = false;
  await Promise.all(
    Array.from({ length: Math.min(4, employees.length) }, async () => {
      while (!signal.aborted && !fatal) {
        const index = next++,
          employee = employees[index];
        if (!employee) return;
        try {
          const summary = await request(flexForecastSummary, [employee.id, { month }, undefined], { signal });
          if (signal.aborted || fatal) return;
          if (summary.employeeId !== employee.id || summary.month !== month)
            throw new Error("forecast_summary_mismatch");
          rows[index] = { employee, summary, error: null };
        } catch (error) {
          if (signal.aborted) return;
          if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
            fatal = true;
            throw error;
          }
          rows[index] = { employee, summary: null, error };
        }
        if (!signal.aborted && !fatal) onProgress(++completed);
      }
    }),
  );
  signal.throwIfAborted();
  return rows;
}

export function sortForecastRows(rows: readonly ForecastRow[], sort: ForecastSort, locale: string): ForecastRow[] {
  const collator = new Intl.Collator(locale, { numeric: true });
  const byCode = (a: ForecastRow, b: ForecastRow) =>
    collator.compare(a.employee.employeeCode, b.employee.employeeCode) || a.employee.id.localeCompare(b.employee.id);
  return rows.toSorted((a, b) => {
    if (sort === "employee_code") return byCode(a, b);
    if (sort === "employee_name") return collator.compare(a.employee.name, b.employee.name) || byCode(a, b);
    const left = sort.startsWith("overtime")
      ? a.summary?.projectedOvertimeSeconds
      : a.summary?.projectedShortageSeconds;
    const right = sort.startsWith("overtime")
      ? b.summary?.projectedOvertimeSeconds
      : b.summary?.projectedShortageSeconds;
    // Unknown values stay after actual zero in both directions.
    if (left == null || right == null) return left == null && right == null ? byCode(a, b) : left == null ? 1 : -1;
    return (sort.endsWith("desc") ? right - left : left - right) || byCode(a, b);
  });
}
