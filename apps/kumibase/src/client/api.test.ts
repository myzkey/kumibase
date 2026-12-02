import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";

import * as endpoints from "../api/generated/client.ts";
import { api, ApiError, authApi, type ApiArgs } from "./api.ts";

beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: () => "newly-selected-company" });
  vi.stubGlobal("location", { href: "https://kumibase.test/" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe("生成した API 契約を使うクライアント", () => {
  it("生成関数から必須の本文・キー・パス・応答を決める", () => {
    expectTypeOf<[{ kind: "clock_in" }]>().not.toMatchTypeOf<Parameters<typeof endpoints.punch>>();
    expectTypeOf<[{ kind: "clock_in" }, { "idempotency-key": string }]>().toMatchTypeOf<
      Parameters<typeof endpoints.punch>
    >();
    expectTypeOf<[string]>().not.toMatchTypeOf<Parameters<typeof endpoints.monthlyReport>>();
    expectTypeOf<[]>().not.toMatchTypeOf<ApiArgs<[headers?: { origin?: string } | undefined]>>();
    expectTypeOf<[undefined]>().toMatchTypeOf<ApiArgs<[headers?: { origin?: string } | undefined]>>();
    expectTypeOf<Awaited<ReturnType<typeof endpoints.punch>>["kind"]>().toEqualTypeOf<
      "clock_in" | "clock_out" | "break_start" | "break_end"
    >();
  });
  it("元の打刻時刻・キー・固定した会社をそのまま送信する", async () => {
    const saved = {
        id: crypto.randomUUID(),
        employeeId: crypto.randomUUID(),
        kind: "clock_in",
        source: "web",
        occurredAt: 1796000000,
        recordedAt: 1796000001,
      },
      fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json(saved, { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    const result = await api(
      endpoints.punch,
      [
        { kind: "clock_in", occurredAt: 1796000000, source: "web" },
        { "idempotency-key": "original-operation", "x-kumibase-tenant": "untrusted-company" },
      ],
      { tenantId: "original-company" },
    );
    expect(result).toEqual(saved);
    const headers = new Headers(fetch.mock.calls[0]?.[1]?.headers);
    expect(headers.get("x-kumibase-tenant")).toBe("original-company");
    expect(headers.get("idempotency-key")).toBe("original-operation");
    expect(fetch).toHaveBeenCalledWith(
      "/api/attendance/punches",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        headers: expect.any(Headers),
        body: JSON.stringify({ kind: "clock_in", occurredAt: 1796000000, source: "web" }),
      }),
    );
  });
  it("パス・クエリを符号化し、読み取り中断の signal を渡す", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json([])),
      signal = new AbortController().signal;
    vi.stubGlobal("fetch", fetch);
    await api(endpoints.punches, ["employee/other", { from: "1796000000", to: "1796000010" }, undefined], {
      tenantId: null,
      signal,
    });
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).has("x-kumibase-tenant")).toBe(false);
    expect(fetch).toHaveBeenCalledWith(
      "/api/attendance/employees/employee%2Fother/punches?from=1796000000&to=1796000010",
      expect.objectContaining({
        method: "GET",
        headers: expect.any(Headers),
        signal,
      }),
    );
  });
  it("HTTP エラーを成功として読まず、未認証の通知も維持する", async () => {
    const dispatch = vi.fn<(event: Event) => boolean>();
    vi.stubGlobal("dispatchEvent", dispatch);
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ code: "unauthenticated" }, { status: 401 })),
    );
    await expect(api(endpoints.employees, [undefined])).rejects.toEqual(new ApiError(401, "unauthenticated"));
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "kumibase:unauthenticated" }));
  });
  it("Better Auth の応答は業務 DTO として扱わず、会社も送信しない", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ success: true }));
    vi.stubGlobal("fetch", fetch);
    expect(await authApi("signOut", {})).toBeUndefined();
    expect(Object.fromEntries(new Headers(fetch.mock.calls[0]?.[1]?.headers))).toEqual({
      accept: "application/json, application/problem+json",
      "accept-language": "ja",
      "content-type": "application/json",
    });
    expect(fetch).toHaveBeenCalledWith(
      "/api/auth/sign-out",
      expect.objectContaining({
        method: "POST",
        headers: expect.any(Headers),
      }),
    );
  });
});

it("Problem Details の type で分類し、HTTP status を本文より優先する", async () => {
  const dispatch = vi.fn<(event: Event) => boolean>();
  vi.stubGlobal("dispatchEvent", dispatch);
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      Response.json(
        {
          type: "https://kumibase.test/api/problems/stale_version",
          title: "更新が競合しました",
          status: 500,
          detail: "任意の説明",
          instance: "urn:uuid:00000000-0000-4000-8000-000000000000",
          code: "forbidden",
          futureExtension: true,
        },
        { status: 409, headers: { "content-type": "application/problem+json; charset=utf-8" } },
      ),
    ),
  );
  const error = await api(endpoints.employees, [undefined]).catch((failure: unknown) => failure);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({
    status: 409,
    code: "stale_version",
    problem: { title: "更新が競合しました", status: 500 },
  });
  expect(dispatch).not.toHaveBeenCalled();
});
