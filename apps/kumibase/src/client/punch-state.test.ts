import { describe, expect, it } from "vitest";

import { availablePunches, clearPending, pendingKey, readPending, storePending } from "./punch-state.ts";

describe("通信が途切れた打刻の再送", () => {
  it("元の時刻とキーを保持し、別の会社・利用者の再送には使わない", () => {
    const rows = new Map<string, string>(),
      storage = {
        getItem: (k: string) => rows.get(k) ?? null,
        setItem: (k: string, v: string) => {
          rows.set(k, v);
        },
        removeItem: (k: string) => {
          rows.delete(k);
        },
      },
      scope = pendingKey("user1", "tenant1", "employee1"),
      operation = { key: "original-key", kind: "clock_in" as const, occurredAt: 1796000000 };
    storePending(storage, scope, operation);
    expect(readPending(storage, scope)).toEqual(operation);
    expect(readPending(storage, pendingKey("user1", "tenant2", "employee1"))).toBeNull();
    expect(readPending(storage, pendingKey("user2", "tenant1", "employee1"))).toBeNull();
    clearPending(storage, scope);
    expect(readPending(storage, scope)).toBeNull();
  });
  it.each([
    "null",
    '{"key":"x","kind":"wrong","occurredAt":1}',
    '{"key":"x","kind":"clock_in","occurredAt":1.5}',
    "invalid JSON",
  ])("不正な保存データを打刻に変換しない: %s", (text) => {
    expect(readPending({ getItem: () => text }, "scope")).toBeNull();
  });
  it("再送情報が保存できなければ新規打刻の前に止める", () => {
    expect(() =>
      storePending(
        {
          setItem: () => {
            throw new Error("quota");
          },
        },
        "scope",
        { key: "key", kind: "clock_in", occurredAt: 1 },
      ),
    ).toThrow("punch_storage_unavailable");
  });
  it("勤務中・休憩中・勤務外で操作を絞る", () => {
    expect(availablePunches(undefined)).toEqual(["clock_in"]);
    expect(availablePunches("clock_in")).toEqual(["break_start", "clock_out"]);
    expect(availablePunches("break_start")).toEqual(["break_end", "clock_out"]);
    expect(availablePunches("clock_out")).toEqual(["clock_in"]);
  });
});
