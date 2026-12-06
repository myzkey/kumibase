import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type FlexForecastSummary } from "../../../shared/api/index.ts";
import { loadForecastRows, sortForecastRows, type ForecastRow } from "./forecast-overview.ts";

const employees = Array.from({ length: 8 }, (_, index) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  employeeCode: `E${index + 1}`,
  name: `社員${index + 1}`,
}));
function summary(employee = employees[0]!): FlexForecastSummary {
  return {
    employeeId: employee.id,
    employeeCode: employee.employeeCode,
    employeeName: employee.name,
    workplaceId: "00000000-0000-4000-8000-111111111111",
    workplaceName: "本社",
    month: "2026-04",
    period: { start: "2026-04-01", end: "2026-04-30" },
    workSystem: "flex",
    status: "ready",
    reasonCode: null,
    asOf: 1,
    actualSeconds: 3600,
    projectedOvertimeSeconds: 0,
    projectedShortageSeconds: 0,
  };
}
const responseFor = (url: string) => Response.json(summary(employees.find((employee) => url.includes(employee.id))));
afterEach(() => vi.unstubAllGlobals());

describe("forecast overview requests and ordering", () => {
  it("limits concurrent calculations to four, reports progress, and keeps roster order", async () => {
    let active = 0,
      peak = 0;
    const release: (() => void)[] = [];
    const fetch = vi.fn<(url: string) => Promise<Response>>(
      (url: string) =>
        new Promise<Response>((resolve) => {
          peak = Math.max(peak, ++active);
          release.push(() => {
            active--;
            resolve(responseFor(url));
          });
        }),
    );
    vi.stubGlobal("fetch", fetch);
    const progress = vi.fn<(completed: number) => void>();
    const pending = loadForecastRows(api, employees, "2026-04", new AbortController().signal, progress);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
    release
      .splice(0)
      .toReversed()
      .forEach((done) => done());
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(8));
    release.splice(0).forEach((done) => done());
    const rows = await pending;
    expect(peak).toBe(4);
    expect(rows.map((row) => row.employee.id)).toEqual(employees.map((employee) => employee.id));
    expect(rows.every((row) => row.summary?.status === "ready")).toBe(true);
    expect(progress.mock.calls.map(([count]) => count)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
  it("cancels queued work and ignores completions from the previous filters", async () => {
    const release: (() => void)[] = [];
    const fetch = vi.fn<(url: string) => Promise<Response>>(
      (url: string) => new Promise<Response>((resolve) => release.push(() => resolve(responseFor(url)))),
    );
    vi.stubGlobal("fetch", fetch);
    const controller = new AbortController(),
      progress = vi.fn<(completed: number) => void>();
    const pending = loadForecastRows(api, employees, "2026-04", controller.signal, progress);
    const rejected = pending.catch((error: unknown) => error);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
    controller.abort();
    release.splice(0).forEach((done) => done());
    await expect(rejected).resolves.toMatchObject({ name: "AbortError" });
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(progress).not.toHaveBeenCalled();
  });
  it("keeps an individual failure distinct from a successful zero forecast", async () => {
    vi.stubGlobal("location", { href: "http://localhost/attendance" });
    vi.stubGlobal(
      "fetch",
      vi.fn<(url: string) => Promise<Response>>((url: string) =>
        Promise.resolve(
          url.includes(employees[1]!.id) ? Response.json({ code: "unavailable" }, { status: 503 }) : responseFor(url),
        ),
      ),
    );
    const rows = await loadForecastRows(api, employees, "2026-04", new AbortController().signal, () => {});
    expect(rows[0]!.summary?.projectedOvertimeSeconds).toBe(0);
    expect(rows[1]!.summary).toBeNull();
    expect(rows[1]!.error).toMatchObject({ status: 503 });
    expect(rows[7]!.summary?.employeeId).toBe(employees[7]!.id);
  });
  it("stops the list when tenant-wide authorization is denied", async () => {
    vi.stubGlobal("location", { href: "http://localhost/attendance" });
    const fetch = vi.fn<() => Promise<Response>>(() =>
      Promise.resolve(Response.json({ code: "forbidden" }, { status: 403 })),
    );
    vi.stubGlobal("fetch", fetch);
    await expect(
      loadForecastRows(api, employees, "2026-04", new AbortController().signal, () => {}),
    ).rejects.toMatchObject({ status: 403 });
    expect(fetch.mock.calls.length).toBeLessThanOrEqual(4);
  });
  it("does not attach a different employee's response to the requested row", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(Response.json(summary(employees[1]))));
    const rows = await loadForecastRows(api, employees.slice(0, 1), "2026-04", new AbortController().signal, () => {});
    expect(rows[0]!.summary).toBeNull();
    expect(rows[0]!.error).toBeInstanceOf(Error);
  });
  it("sorts numeric forecasts both ways, keeps unknowns last, and leaves inputs unchanged", () => {
    const rows: ForecastRow[] = [
      { employee: employees[0]!, summary: null, error: null },
      {
        employee: employees[1]!,
        summary: { ...summary(employees[1]), projectedOvertimeSeconds: 0, projectedShortageSeconds: 20 },
        error: null,
      },
      {
        employee: employees[2]!,
        summary: { ...summary(employees[2]), projectedOvertimeSeconds: 10, projectedShortageSeconds: 0 },
        error: null,
      },
    ];
    const before = structuredClone(rows);
    for (const [sort, expected] of [
      ["overtime_desc", ["E3", "E2", "E1"]],
      ["overtime_asc", ["E2", "E3", "E1"]],
      ["shortage_desc", ["E2", "E3", "E1"]],
      ["shortage_asc", ["E3", "E2", "E1"]],
      ["employee_code", ["E1", "E2", "E3"]],
    ] as const)
      expect(sortForecastRows(rows, sort, "ja").map((row) => row.employee.employeeCode)).toEqual(expected);
    expect(rows).toEqual(before);
  });
});
