export type PunchKind = "clock_in" | "clock_out" | "break_start" | "break_end";
export type PendingPunch = { key: string; kind: PunchKind; occurredAt: number };
const kind = (v: unknown): v is PunchKind =>
  v === "clock_in" || v === "clock_out" || v === "break_start" || v === "break_end";
export const pendingKey = (user: string, tenant: string, employee: string) =>
  `kumibase.punch.${user}.${tenant}.${employee}`;
export function readPending(storage: Pick<Storage, "getItem">, scope: string): PendingPunch | null {
  try {
    const text = storage.getItem(scope);
    if (!text) return null;
    const p: unknown = JSON.parse(text);
    if (
      typeof p === "object" &&
      p !== null &&
      "key" in p &&
      typeof p.key === "string" &&
      /^[A-Za-z0-9._:-]{1,128}$/.test(p.key) &&
      "kind" in p &&
      kind(p.kind) &&
      "occurredAt" in p &&
      typeof p.occurredAt === "number" &&
      Number.isSafeInteger(p.occurredAt) &&
      p.occurredAt >= 0
    )
      return { key: p.key, kind: p.kind, occurredAt: p.occurredAt };
  } catch {
    /* 保存できない環境では、新しい打刻の保存段階で止める */
  }
  return null;
}
export function storePending(storage: Pick<Storage, "setItem">, scope: string, p: PendingPunch): void {
  try {
    storage.setItem(scope, JSON.stringify(p));
  } catch {
    throw new Error("punch_storage_unavailable");
  }
}
export function clearPending(storage: Pick<Storage, "removeItem">, scope: string): void {
  try {
    storage.removeItem(scope);
  } catch {
    /* 保存済みの応答を再送しても二重の打刻にはならない */
  }
}
export function availablePunches(lastKind: string | undefined): PunchKind[] {
  if (lastKind === "clock_in" || lastKind === "break_end") return ["break_start", "clock_out"];
  if (lastKind === "break_start") return ["break_end", "clock_out"];
  return ["clock_in"];
}
