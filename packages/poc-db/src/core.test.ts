import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { auditEventStatement, ConflictError, sealAuditEvents, verifySealedChain } from "./core.ts";
import {
  d1Harness,
  findPgBin,
  type Harness,
  type PgCluster,
  pgHarness,
  sqliteHarness,
  startPgCluster,
  T1,
  failureReason,
} from "./test-setup.ts";

/**
 * 監査ログの方式B「追記してから封印する」の契約テスト。
 * 書き込み時は監査イベントを INSERT するだけで、チェーンの先頭を奪い合わない。
 */
const pgBin = findPgBin();
let cluster: PgCluster | null = null;
beforeAll(async () => {
  if (pgBin) cluster = await startPgCluster(pgBin);
}, 60_000);
afterAll(() => cluster?.stop());

const harnesses: [string, () => Promise<Harness>][] = [
  ["sqlite", async () => sqliteHarness()],
  ["d1", () => d1Harness(false)],
  ...(pgBin ? ([["postgres", () => pgHarness(cluster!)]] as [string, () => Promise<Harness>][]) : []),
];

const rename = (name: string, version: number) => ({
  sql: "UPDATE employees SET name = ?, version = version + 1 WHERE tenant_id = ? AND id = ? AND version = ?",
  params: [name, T1, "e1", version],
  expectChanges: 1,
});

describe.each(harnesses)("%s(方式B)", (_name, make) => {
  let h: Harness;
  beforeAll(async () => {
    h = await make();
  }, 60_000);
  afterAll(async () => h?.close());

  it("同時に30件書いても競合せず、すべて1回で確定する", async () => {
    const started = performance.now();
    await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        h.exec.commit(T1, [auditEventStatement(T1, { action: "punch", payload: { i } })]),
      ),
    );
    const ms = Math.round(performance.now() - started);
    console.log(`[${h.name}] 方式B: 30件の同時書き込み ${ms}ms`);
    expect(await verifySealedChain(h.exec, T1)).toEqual({ ok: true, sealed: 0, unsealed: 30 });
  });

  it("封印すると、追記された順にチェーンが付く", async () => {
    expect(await sealAuditEvents(h.exec, T1, { batchSize: 7 })).toBe(30);
    expect(await verifySealedChain(h.exec, T1)).toEqual({ ok: true, sealed: 30, unsealed: 0 });
  });

  it("業務の書き込みが競合したら、監査イベントも残らない", async () => {
    await expect(
      h.exec.commit(T1, [rename("X", 999), auditEventStatement(T1, { action: "employee.rename", payload: {} })]),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await verifySealedChain(h.exec, T1)).toMatchObject({ unsealed: 0 });
  });

  it("封印処理が同時に走ってもチェーンは分岐しない", async () => {
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        h.exec.commit(T1, [auditEventStatement(T1, { action: "punch", payload: { j: i } })]),
      ),
    );
    const counts = await Promise.all([
      sealAuditEvents(h.exec, T1, { batchSize: 5 }),
      sealAuditEvents(h.exec, T1, { batchSize: 5 }),
      sealAuditEvents(h.exec, T1, { batchSize: 5 }),
    ]);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(20);
    expect(await verifySealedChain(h.exec, T1)).toEqual({ ok: true, sealed: 50, unsealed: 0 });
  }, 30_000);

  it("封印済みの行は書き換えられず、未封印の行も封印の列以外は書き換えられない", async () => {
    expect(
      await failureReason(
        h.exec.commit(T1, [
          { sql: "UPDATE audit_events SET hash = 'x' WHERE tenant_id = ? AND seq = 1", params: [T1] },
        ]),
      ),
    ).toMatch(/append-only|permission denied/);
    await h.exec.commit(T1, [auditEventStatement(T1, { action: "punch", payload: {} })]);
    expect(
      await failureReason(
        h.exec.commit(T1, [
          { sql: "UPDATE audit_events SET payload = '{}' WHERE tenant_id = ? AND hash IS NULL", params: [T1] },
        ]),
      ),
    ).toMatch(/append-only|permission denied/);
    expect(
      await failureReason(h.exec.commit(T1, [{ sql: "DELETE FROM audit_events WHERE tenant_id = ?", params: [T1] }])),
    ).toMatch(/append-only|permission denied/);
  });

  it("特権で書き換えられた封印済みの行は検証で検出できる", async () => {
    await h.tamperEvent(10);
    expect(await verifySealedChain(h.exec, T1)).toMatchObject({ ok: false, brokenAt: 10 });
  });
});
