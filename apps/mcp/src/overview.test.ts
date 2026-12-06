import { describe, expect, it, vi } from "vitest";

import { KumibaseApi, type Fetch } from "./api-client.ts";
import { overview, type Sort } from "./overview.ts";
import { exampleSession } from "./test-helpers.ts";

const employees = Array.from({ length: 9 }, (_, index) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  employeeCode: `F${index}`,
  name: `Employee ${8 - index}`,
  nameKana: null,
  hireDate: "2026-04-01",
  retireDate: null,
  version: 1,
}));
const input = { month: "2026-04", sort: "overtime_desc" as const, offset: 0, limit: 50 };
const signal = () => new AbortController().signal;
function api(failure?: number, count = employees.length) {
  let active = 0,
    peak = 0;
  const fetch = vi.fn<Fetch>(async (url) => {
    const path =
      typeof url === "string" ? new URL(url).pathname : url instanceof URL ? url.pathname : new URL(url.url).pathname;
    if (path === "/api/employees")
      return Response.json(Array.from({ length: count }, (_, index) => employees[index % employees.length]));
    const id = path.split("/")[4];
    const index = employees.findIndex((employee) => employee.id === id);
    if (failure && index === 0) return Response.json({}, { status: failure });
    active++;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 1));
    active--;
    const employee = employees[index]!;
    return Response.json({
      employeeId: employee.id,
      employeeCode: employee.employeeCode,
      employeeName: employee.name,
      workplaceId: null,
      workplaceName: null,
      month: "2026-04",
      period: null,
      workSystem: null,
      status: index === 8 ? "unconfigured" : "ready",
      reasonCode: null,
      asOf: 1775098800,
      actualSeconds: index === 8 ? null : 3600,
      projectedOvertimeSeconds: index === 8 ? null : index * 3600,
      projectedShortageSeconds: index === 8 ? null : (7 - index) * 3600,
    });
  });
  return { client: new KumibaseApi(exampleSession(), "en", fetch), fetch, peak: () => peak };
}
describe("MCP forecast overview", () => {
  it.each<[{ sort: Sort; first: string }]>([
    [{ sort: "overtime_desc", first: "F7" }],
    [{ sort: "overtime_asc", first: "F0" }],
    [{ sort: "shortage_desc", first: "F0" }],
    [{ sort: "shortage_asc", first: "F7" }],
    [{ sort: "employee_code", first: "F0" }],
    [{ sort: "employee_name", first: "F8" }],
  ])("sorts $sort and paginates after calculation", async ({ sort, first }) => {
    const mock = api();
    const page = await overview(mock.client, { ...input, sort, limit: 2 }, signal());
    expect(page.items[0]?.employeeCode).toBe(first);
    expect(page.totalEmployees).toBe(9);
    expect(page.items).toHaveLength(2);
    expect(page.nextOffset).toBe(2);
    expect(mock.peak()).toBeLessThanOrEqual(4);
    const full = await overview(mock.client, { ...input, sort }, signal());
    const lastNumber = full.items.at(-1)?.summary?.projectedOvertimeSeconds;
    expect(sort === "employee_code" || sort === "employee_name" || lastNumber === null).toBe(true);
  });
  it("preserves partial failures with unknown numbers instead of reporting zero", async () => {
    const result = await overview(api(500).client, input, signal());
    expect(result.items.find((item) => item.employeeCode === "F0")).toMatchObject({
      employeeCode: "F0",
      summary: null,
      error: { code: "request_failed" },
    });
    expect(result.items.find((item) => item.employeeCode === "F8")?.summary?.projectedOvertimeSeconds).toBeNull();
  });
  it.each([401, 403])("fails the complete result after authorization failure %s", async (status) => {
    await expect(overview(api(status).client, input, signal())).rejects.toThrow(
      status === 401 ? "session_expired" : "forbidden",
    );
  });
  it("filters before calculating and rejects inaccessible requested IDs", async () => {
    const mock = api();
    const result = await overview(mock.client, { ...input, employeeIds: [employees[2]!.id] }, signal());
    expect(result.items).toHaveLength(1);
    expect(mock.fetch).toHaveBeenCalledTimes(2);
    await expect(overview(mock.client, { ...input, employeeIds: [crypto.randomUUID()] }, signal())).rejects.toThrow(
      "employee_not_found",
    );
  });
  it("rejects excessive work and cancellation before starting employee calculations", async () => {
    const excessive = api(undefined, 501);
    await expect(overview(excessive.client, input, signal())).rejects.toThrow("too_many_employees");
    expect(excessive.fetch).toHaveBeenCalledTimes(1);
    const aborted = new AbortController();
    aborted.abort();
    await expect(overview(api().client, input, aborted.signal)).rejects.toThrow("abort");
  });
});
