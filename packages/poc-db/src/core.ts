import { sha256Hex } from "@kumibase/platform-domain";
export { sha256Hex };

/**
 * PoC: DB に依存しない書き込みの単位。
 *
 * D1 は対話的なトランザクション(BEGIN … COMMIT)を受け付けず、batch の原子性だけを保証する。
 * そこで全 DB 共通の書き込みの形を「読む → 判断する → 前提条件つきの文の組を一括で確定する」にする。
 * 前提条件は「この文が変更する行数」で表し、合わなければ全体を取り消して ConflictError にする。
 */
export type Statement = {
  /** プレースホルダは ? で書く(PostgreSQL 用には実行時に変換する) */
  sql: string;
  params: unknown[];
  /** この文が変更すべき行数。合わなければ競合として全体を取り消す */
  expectChanges?: number;
};

export class ConflictError extends Error {
  override name = "ConflictError";
}

export interface Executor {
  readonly dialect: "postgres" | "sqlite" | "d1";
  /** テナントの文脈で読む */
  read<T = Record<string, unknown>>(tenantId: string, stmt: Statement): Promise<T[]>;
  /** 文の組を原子的に確定する。前提条件が崩れていれば ConflictError */
  commit(tenantId: string, statements: Statement[]): Promise<void>;
}

export const GENESIS_HASH = "0".repeat(64);

export type AuditEntry = {
  action: string;
  payload: Record<string, unknown>;
};

async function chainHash(tenantId: string, seq: number, prevHash: string, entry: AuditEntry): Promise<string> {
  return sha256Hex(JSON.stringify([tenantId, seq, prevHash, entry.action, entry.payload]));
}

/**
 * 業務の書き込みと監査ログを同じ単位で確定する。
 * チェーンの先頭(audit_heads)を条件付きで進めることで、同時に追記されても分岐しない。
 * 先頭の競合だけなら読み直して再試行する。業務の前提条件の競合は再試行しない(呼び出し側が判断する)。
 */
export async function commitWithAudit(
  exec: Executor,
  tenantId: string,
  business: Statement[],
  entry: AuditEntry,
  opts: { maxAttempts?: number; businessIsRetryable?: boolean } = {},
): Promise<{ seq: number; attempts: number }> {
  const maxAttempts = opts.maxAttempts ?? 50;
  for (let attempt = 1; ; attempt++) {
    const [head] = await exec.read<{ seq: number; hash: string }>(tenantId, {
      sql: "SELECT seq, hash FROM audit_heads WHERE tenant_id = ?",
      params: [tenantId],
    });
    if (!head) throw new Error(`audit head missing for tenant ${tenantId}`);
    const seq = Number(head.seq) + 1;
    const hash = await chainHash(tenantId, seq, head.hash, entry);
    const audit: Statement[] = [
      {
        sql: "UPDATE audit_heads SET seq = ?, hash = ? WHERE tenant_id = ? AND seq = ?",
        params: [seq, hash, tenantId, Number(head.seq)],
        expectChanges: 1,
      },
      {
        sql: "INSERT INTO audit_logs (tenant_id, seq, prev_hash, hash, action, payload) VALUES (?, ?, ?, ?, ?, ?)",
        params: [tenantId, seq, head.hash, hash, entry.action, JSON.stringify(entry.payload)],
      },
    ];
    try {
      await exec.commit(tenantId, [...business, ...audit]);
      return { seq, attempts: attempt };
    } catch (e) {
      const retryable = e instanceof ConflictError || isUniqueViolation(e);
      if (!retryable || attempt >= maxAttempts) throw e;
      if (business.some((s) => s.expectChanges !== undefined) && !opts.businessIsRetryable) {
        // 業務側の前提が崩れたのか先頭の競合なのかを区別するため、先頭が動いたかを確かめる
        const [now] = await exec.read<{ seq: number }>(tenantId, {
          sql: "SELECT seq FROM audit_heads WHERE tenant_id = ?",
          params: [tenantId],
        });
        if (Number(now?.seq) === Number(head.seq)) throw e;
      }
      await new Promise((r) => setTimeout(r, Math.random() * 5 * attempt));
    }
  }
}

/**
 * 一意制約の違反か。Drizzle はドライバのエラーを "Failed query: ..." で包むため、
 * 原因(cause)をたどり、PostgreSQL は SQLSTATE 23505、SQLite・D1 はメッセージで判定する。
 */
function isUniqueViolation(e: unknown): boolean {
  for (let cur: unknown = e, depth = 0; cur && depth < 5; cur = (cur as { cause?: unknown }).cause, depth++) {
    if ((cur as { code?: unknown }).code === "23505") return true;
    if (/UNIQUE constraint failed|duplicate key value/.test(String((cur as Error).message ?? cur))) return true;
  }
  return false;
}

/** チェーンを最初から検証する。改ざん・欠落・分岐があれば、その位置を返す */
export async function verifyChain(
  exec: Executor,
  tenantId: string,
): Promise<{ ok: boolean; length: number; brokenAt?: number }> {
  const rows = await exec.read<{ seq: number; prev_hash: string; hash: string; action: string; payload: string }>(
    tenantId,
    {
      sql: "SELECT seq, prev_hash, hash, action, payload FROM audit_logs WHERE tenant_id = ? ORDER BY seq",
      params: [tenantId],
    },
  );
  let prev = GENESIS_HASH;
  for (const [i, r] of rows.entries()) {
    const seq = Number(r.seq);
    if (seq !== i + 1 || r.prev_hash !== prev) return { ok: false, length: rows.length, brokenAt: seq };
    const expected = await chainHash(tenantId, seq, prev, {
      action: r.action,
      payload: JSON.parse(r.payload) as Record<string, unknown>,
    });
    if (expected !== r.hash) return { ok: false, length: rows.length, brokenAt: seq };
    prev = r.hash;
  }
  const [head] = await exec.read<{ seq: number; hash: string }>(tenantId, {
    sql: "SELECT seq, hash FROM audit_heads WHERE tenant_id = ?",
    params: [tenantId],
  });
  if (!head || Number(head.seq) !== rows.length || head.hash !== prev)
    return { ok: false, length: rows.length, brokenAt: rows.length };
  return { ok: true, length: rows.length };
}

/* ------------------------------------------------------------------ */
/* 方式B: 追記してから封印する                                          */
/* ------------------------------------------------------------------ */

/** 業務の書き込みに添える監査イベント。先頭を読まないので、同時に書いても競合しない */
export function auditEventStatement(tenantId: string, entry: AuditEntry): Statement {
  return {
    sql: "INSERT INTO audit_events (tenant_id, action, payload) VALUES (?, ?, ?)",
    params: [tenantId, entry.action, JSON.stringify(entry.payload)],
  };
}

/**
 * 未封印の監査イベントに、追記された順(id 順)でチェーンを付ける。
 * 封印処理が同時に走っても、先頭(audit_heads)の条件付き更新で一方だけが成功する。
 */
export async function sealAuditEvents(
  exec: Executor,
  tenantId: string,
  opts: { batchSize?: number; maxAttempts?: number } = {},
): Promise<number> {
  const batchSize = opts.batchSize ?? 50;
  let sealed = 0;
  for (let attempt = 1; ;) {
    const [head] = await exec.read<{ seq: number; hash: string }>(tenantId, {
      sql: "SELECT seq, hash FROM audit_heads WHERE tenant_id = ?",
      params: [tenantId],
    });
    if (!head) throw new Error(`audit head missing for tenant ${tenantId}`);
    const rows = await exec.read<{ id: number; action: string; payload: string }>(tenantId, {
      sql: "SELECT id, action, payload FROM audit_events WHERE tenant_id = ? AND hash IS NULL ORDER BY id LIMIT ?",
      params: [tenantId, batchSize],
    });
    if (rows.length === 0) return sealed;
    let seq = Number(head.seq);
    let prev = head.hash;
    const statements: Statement[] = [];
    for (const r of rows) {
      seq += 1;
      const hash = await chainHash(tenantId, seq, prev, {
        action: r.action,
        payload: JSON.parse(r.payload) as Record<string, unknown>,
      });
      statements.push({
        sql: "UPDATE audit_events SET seq = ?, prev_hash = ?, hash = ? WHERE tenant_id = ? AND id = ? AND hash IS NULL",
        params: [seq, prev, hash, tenantId, Number(r.id)],
        expectChanges: 1,
      });
      prev = hash;
    }
    statements.push({
      sql: "UPDATE audit_heads SET seq = ?, hash = ? WHERE tenant_id = ? AND seq = ?",
      params: [seq, prev, tenantId, Number(head.seq)],
      expectChanges: 1,
    });
    try {
      await exec.commit(tenantId, statements);
      sealed += rows.length;
    } catch (e) {
      if (!(e instanceof ConflictError || isUniqueViolation(e)) || attempt >= (opts.maxAttempts ?? 20)) throw e;
      attempt++;
      await new Promise((r) => setTimeout(r, Math.random() * 10));
    }
  }
}

/** 封印済みのチェーンを検証する。未封印の件数も返す */
export async function verifySealedChain(
  exec: Executor,
  tenantId: string,
): Promise<{ ok: boolean; sealed: number; unsealed: number; brokenAt?: number }> {
  const rows = await exec.read<{
    seq: number | null;
    prev_hash: string | null;
    hash: string | null;
    action: string;
    payload: string;
  }>(tenantId, {
    sql: "SELECT seq, prev_hash, hash, action, payload FROM audit_events WHERE tenant_id = ? ORDER BY seq IS NULL, seq",
    params: [tenantId],
  });
  const sealedRows = rows.filter((r) => r.hash !== null);
  let prev = GENESIS_HASH;
  for (const [i, r] of sealedRows.entries()) {
    const seq = Number(r.seq);
    if (seq !== i + 1 || r.prev_hash !== prev)
      return { ok: false, sealed: sealedRows.length, unsealed: rows.length - sealedRows.length, brokenAt: seq };
    const expected = await chainHash(tenantId, seq, prev, {
      action: r.action,
      payload: JSON.parse(r.payload) as Record<string, unknown>,
    });
    if (expected !== r.hash)
      return { ok: false, sealed: sealedRows.length, unsealed: rows.length - sealedRows.length, brokenAt: seq };
    prev = r.hash!;
  }
  return { ok: true, sealed: sealedRows.length, unsealed: rows.length - sealedRows.length };
}
