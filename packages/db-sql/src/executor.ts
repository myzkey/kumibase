import { ConflictError } from "@kumibase/platform-domain";

/**
 * 3つの DB で共通の SQL の実行(ADR-0003・0005)。
 * プレースホルダは ? で書く。PostgreSQL の実行部が $1, $2 … に置き換える。
 * 型は3つの DB で共通の範囲に限る: ID・文字列・日付は TEXT、瞬間はエポック秒の整数、真偽は 0/1、JSON は TEXT。
 */
export type SqlValue = string | number | null;
export type Row = Record<string, unknown>;

export type SqlStatement = {
  sql: string;
  params: readonly SqlValue[];
  /** この文が変更すべき行数。合わなければ全体を取り消して ConflictError */
  expectChanges?: number;
};

export type TenantScope = { tenantId: string };

/** DB ごとの実行部 */
export interface SqlExecutor {
  /** scope があればテナントの文脈で読む(PostgreSQL では RLS の文脈を設定する)。null はテナントにまたがる識別の読み取り */
  read(scope: TenantScope | null, sql: string, params: readonly SqlValue[]): Promise<Row[]>;
  /** Optional adapter operation: validate the single tenant and read atomically in one round trip. */
  readSingleTenant?(scope: TenantScope, sql: string, params: readonly SqlValue[]): Promise<Row[]>;
  /** 文の組を原子的に確定する。前提条件の崩れ・一意制約の違反は ConflictError に変換する */
  commit(scope: TenantScope, statements: readonly SqlStatement[]): Promise<void>;
}

/**
 * ドライバのエラーが一意制約・主キーの違反か。ラップされたエラーは cause をたどる(ADR-0005)。
 * PostgreSQL は SQLSTATE 23505、SQLite・D1 は制約エラーで判定する。
 */
export function isUniqueViolation(error: unknown): boolean {
  for (let cur: unknown = error, depth = 0; cur instanceof Object && depth < 5; depth++) {
    if (
      "code" in cur &&
      (cur.code === "23505" || cur.code === "SQLITE_CONSTRAINT_UNIQUE" || cur.code === "SQLITE_CONSTRAINT_PRIMARYKEY")
    )
      return true;
    if (cur instanceof Error && /UNIQUE constraint failed|duplicate key value/.test(cur.message)) return true;
    cur = "cause" in cur ? cur.cause : undefined;
  }
  return false;
}

export function conflict(message: string, cause?: unknown): ConflictError {
  const e = new ConflictError("conflict", message);
  if (cause !== undefined) e.cause = cause;
  return e;
}
