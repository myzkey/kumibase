import { type SQL, sql } from "drizzle-orm";

import type { Statement } from "./core.ts";

/** ? のプレースホルダを Drizzle の SQL に変換する(方言ごとのプレースホルダは Drizzle が付ける) */
export function toSql(s: Statement): SQL {
  const parts = s.sql.split("?");
  if (parts.length - 1 !== s.params.length) throw new Error(`placeholder count mismatch: ${s.sql}`);
  const chunks: SQL[] = [sql.raw(parts[0]!)];
  for (let i = 1; i < parts.length; i++) chunks.push(sql`${s.params[i - 1]}`, sql.raw(parts[i]!));
  return sql.join(chunks, sql.raw(""));
}

/** 1社1インスタンスの DB では、設定されたテナント以外の操作をアプリ層で拒否する */
export function assertInstanceTenant(instanceTenantId: string, tenantId: string): void {
  if (tenantId !== instanceTenantId) throw new Error(`tenant ${tenantId} is not served by this instance`);
}
