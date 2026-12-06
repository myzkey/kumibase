import type * as schema from "@kumibase/api-contract/schemas";
import type { z } from "zod";

import type { KumibaseApi } from "./api-client.ts";
import { McpFailure, errorMessage } from "./messages.ts";

export type Summary = z.infer<typeof schema.flexForecastSummary>;
export type Sort =
  | "overtime_desc"
  | "overtime_asc"
  | "shortage_desc"
  | "shortage_asc"
  | "employee_code"
  | "employee_name";
export async function overview(
  api: KumibaseApi,
  input: { month: string; sort: Sort; offset: number; limit: number; employeeIds?: string[] | undefined },
  signal: AbortSignal,
) {
  const employees = await api.employees(signal);
  const ids = input.employeeIds ? new Set(input.employeeIds) : null;
  const selected = employees.filter((employee) => !ids || ids.has(employee.id));
  if (ids && selected.length !== ids.size) throw new McpFailure("employee_not_found", 404);
  if (selected.length > 500) throw new McpFailure("too_many_employees");
  type Row = {
    employeeId: string;
    employeeCode: string;
    employeeName: string;
    summary: Summary | null;
    error: { code: string; message: string } | null;
  };
  const rows: Row[] = [];
  // Small bounded waves keep the upstream server's work bounded too.
  for (let start = 0; start < selected.length; start += 4) {
    signal.throwIfAborted();
    const batch = await Promise.all(
      selected.slice(start, start + 4).map(async (employee): Promise<Row> => {
        try {
          const summary = await api.summary(employee.id, input.month, signal);
          if (summary.employeeId !== employee.id || summary.month !== input.month)
            throw new McpFailure("invalid_response");
          return {
            employeeId: employee.id,
            employeeCode: employee.employeeCode,
            employeeName: employee.name,
            summary,
            error: null,
          };
        } catch (error) {
          if (signal.aborted || !(error instanceof McpFailure) || error.status === 401 || error.status === 403)
            throw error;
          return {
            employeeId: employee.id,
            employeeCode: employee.employeeCode,
            employeeName: employee.name,
            summary: null,
            error: errorMessage(error, api.language),
          };
        }
      }),
    );
    rows.push(...batch);
  }
  const collator = new Intl.Collator(api.language, { numeric: true });
  const sorted = rows.toSorted((a, b) => {
    const byCode = () => collator.compare(a.employeeCode, b.employeeCode) || a.employeeId.localeCompare(b.employeeId);
    if (input.sort === "employee_code") return byCode();
    if (input.sort === "employee_name") return collator.compare(a.employeeName, b.employeeName) || byCode();
    const left = input.sort.startsWith("overtime")
      ? a.summary?.projectedOvertimeSeconds
      : a.summary?.projectedShortageSeconds;
    const right = input.sort.startsWith("overtime")
      ? b.summary?.projectedOvertimeSeconds
      : b.summary?.projectedShortageSeconds;
    if (left == null || right == null) return left == null && right == null ? byCode() : left == null ? 1 : -1;
    return (input.sort.endsWith("desc") ? right - left : left - right) || byCode();
  });
  return {
    month: input.month,
    sort: input.sort,
    totalEmployees: sorted.length,
    offset: input.offset,
    nextOffset: input.offset + input.limit < sorted.length ? input.offset + input.limit : null,
    items: sorted.slice(input.offset, input.offset + input.limit),
  };
}
