import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { commitWithAudit, ConflictError, verifyChain } from "./core.ts";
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
 * 実行部の契約テスト。同じテストを全 DB で走らせ、振る舞いが揃っていること(パリティ)を確かめる。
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
  ["d1 (drizzle)", () => d1Harness(true)],
  ...(pgBin ? ([["postgres", () => pgHarness(cluster!)]] as [string, () => Promise<Harness>][]) : []),
];

const updateName = (name: string, version: number) => ({
  sql: "UPDATE employees SET name = ?, version = version + 1 WHERE tenant_id = ? AND id = ? AND version = ?",
  params: [name, T1, "e1", version],
  expectChanges: 1,
});
const readEmployee = async (h: Harness) =>
  (
    await h.exec.read<{ name: string; version: number }>(T1, {
      sql: "SELECT name, version FROM employees WHERE tenant_id = ? AND id = ?",
      params: [T1, "e1"],
    })
  )[0]!;

describe.each(harnesses)("%s", (_name, make) => {
  let h: Harness;
  beforeAll(async () => {
    h = await make();
  }, 60_000);
  afterAll(async () => h?.close());

  it("前提条件が崩れた書き込みは、組の全体を取り消す", async () => {
    await expect(
      h.exec.commit(T1, [
        { sql: "INSERT INTO employees (id, tenant_id, name) VALUES (?, ?, ?)", params: ["tmp", T1, "一時"] },
        updateName("誤り", 999),
      ]),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(
      await h.exec.read(T1, { sql: "SELECT id FROM employees WHERE tenant_id = ? AND id = ?", params: [T1, "tmp"] }),
    ).toEqual([]);
  });

  it("楽観ロック: 同じ版を読んだ2つの更新のうち、後のものは競合になる", async () => {
    const a = await readEmployee(h);
    const b = await readEmployee(h);
    await h.exec.commit(T1, [updateName("A", Number(a.version))]);
    await expect(h.exec.commit(T1, [updateName("B", Number(b.version))])).rejects.toBeInstanceOf(ConflictError);
    expect((await readEmployee(h)).name).toBe("A");
  });

  it("業務の書き込みが競合したら、監査ログも残らない", async () => {
    const before = await h.countAll("audit_logs");
    await expect(
      commitWithAudit(h.exec, T1, [updateName("X", 999)], { action: "employee.rename", payload: { id: "e1" } }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await h.countAll("audit_logs")).toBe(before);
  });

  it("業務の書き込みと監査ログは一緒に確定する", async () => {
    const v = Number((await readEmployee(h)).version);
    const before = await h.countAll("audit_logs");
    await commitWithAudit(h.exec, T1, [updateName("C", v)], {
      action: "employee.rename",
      payload: { id: "e1", to: "C" },
    });
    expect(await h.countAll("audit_logs")).toBe(before + 1);
    expect((await readEmployee(h)).name).toBe("C");
  });

  it("同時に追記しても監査ログのチェーンは分岐しない", async () => {
    const before = (await verifyChain(h.exec, T1)).length;
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, i) => commitWithAudit(h.exec, T1, [], { action: "punch", payload: { i } })),
    );
    const seqs = results.map((r) => r.seq).toSorted((a, b) => a - b);
    expect(seqs).toEqual(Array.from({ length: 30 }, (_, i) => before + i + 1));
    const chain = await verifyChain(h.exec, T1);
    expect(chain).toEqual({ ok: true, length: before + 30 });
    // 競合が実際に起き、再試行で解消されたこと
    expect(results.some((r) => r.attempts > 1)).toBe(true);
    const attempts = results.map((r) => r.attempts);
    console.log(
      `[${h.name}] 30件の同時追記: 試行回数の合計 ${attempts.reduce((a, b) => a + b, 0)}, 最大 ${Math.max(...attempts)}`,
    );
  }, 60_000);

  it("監査ログは更新も削除もできない", async () => {
    expect(
      await failureReason(
        h.exec.commit(T1, [{ sql: "UPDATE audit_logs SET action = 'x' WHERE tenant_id = ?", params: [T1] }]),
      ),
    ).toMatch(/append-only|permission denied/);
    expect(
      await failureReason(h.exec.commit(T1, [{ sql: "DELETE FROM audit_logs WHERE tenant_id = ?", params: [T1] }])),
    ).toMatch(/append-only|permission denied/);
  });

  it("特権で書き換えられた監査ログは検証で検出できる", async () => {
    await h.tamper(3);
    expect(await verifyChain(h.exec, T1)).toMatchObject({ ok: false, brokenAt: 3 });
  });
});
