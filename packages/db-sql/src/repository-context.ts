import type { FutureSettingCorrection } from "@kumibase/attendance-domain";
import type { CalendarDate, TenantId, Timestamp, Version } from "@kumibase/platform-domain";

import type { Row, SqlExecutor, SqlStatement, SqlValue } from "./executor.ts";
import { object, str } from "./row.ts";

export type Stage = (tenantId: TenantId, sql: string, params: readonly SqlValue[], expectChanges?: number) => void;
export type Defer = (tenantId: TenantId, prepare: () => Promise<SqlStatement[]>) => void;
export type RepositoryContext = { db: SqlExecutor; stage: Stage; defer: Defer };
export type Values = Record<string, SqlValue>;
const quote = (name: string) => `"${name}"`;

/** 識別子はこのアダプタ内の定数だけ。値はすべてバインドする。 */
export function insert(c: RepositoryContext, tenant: TenantId, table: string, values: Values): void {
  const columns = Object.keys(values);
  c.stage(
    tenant,
    `INSERT INTO ${table} (${columns.map(quote).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
    Object.values(values),
  );
}
export function update(c: RepositoryContext, tenant: TenantId, table: string, key: Values, values: Values): void {
  c.stage(
    tenant,
    `UPDATE ${table} SET ${Object.keys(values)
      .map((k) => `${quote(k)} = ?`)
      .join(", ")} WHERE tenant_id = ? AND ${Object.keys(key)
      .map((k) => `${quote(k)} = ?`)
      .join(" AND ")}`,
    [...Object.values(values), tenant.value, ...Object.values(key)],
    1,
  );
}
export function updateVersion(
  c: RepositoryContext,
  tenant: TenantId,
  table: string,
  key: Values,
  version: Version,
  values: Values,
): void {
  update(c, tenant, table, { ...key, version: version.value }, { ...values, version: version.next().value });
}
export const read = (c: RepositoryContext, tenant: TenantId, sql: string, params: readonly SqlValue[]) =>
  c.db.read({ tenantId: tenant.value }, sql, [tenant.value, ...params]);

/** 一度の SELECT でヘッダーと履歴を読み、版と子の読み取りの間に更新が割り込むのを防ぐ。 */
const futureDetails = {
  work_system_versions: {
    kind: "system",
    columns:
      "tenant_id work_system_id effective_from kind start end break_seconds settlement_months frame_basis contract_seconds fixed_weekdays flex_standard_day_seconds flex_operation_review",
  },
  attendance_assignments: {
    kind: "assignment",
    columns:
      "tenant_id employee_id effective_from work_system_id leave_grant_class leave_grant_method grant_month_day weekly_workdays annual_workdays weekly_contract_seconds hourly_leave_agreement",
  },
  work_rules: {
    kind: "rule",
    columns:
      "tenant_id workplace_id effective_from week_start closing_day auto_deduct_break legal_holiday_kind legal_holiday_day",
  },
  holiday_calendars: {
    kind: "calendar",
    columns: "tenant_id workplace_id effective_from weekdays include_national_holidays",
  },
} as const;
type FutureDetail = keyof typeof futureDetails;
function isFutureDetail(detail: string): detail is FutureDetail {
  return Object.hasOwn(futureDetails, detail);
}

export async function historyRows(
  c: RepositoryContext,
  tenant: TenantId,
  header: string,
  detail: string,
  key: string,
  id: string,
  headerKey = key,
): Promise<Row[]> {
  if (!isFutureDetail(detail))
    return read(
      c,
      tenant,
      `SELECT h.*, v.* FROM ${header} h JOIN ${detail} v ON v.tenant_id = h.tenant_id AND v.${key} = h.${headerKey} WHERE h.tenant_id = ? AND h.${headerKey} = ? ORDER BY v.effective_from`,
      [id],
    );
  const { kind, columns } = futureDetails[detail];
  const rows = await read(
    c,
    tenant,
    `SELECT h.*, v.*, h.tenant_id AS future_tenant, h.${headerKey} AS future_owner, d.effective_from AS resolved_date, o.payload AS future_payload
    FROM ${header} h JOIN (
      SELECT tenant_id, ${key} AS owner, effective_from FROM ${detail}
      UNION SELECT tenant_id, aggregate_id AS owner, effective_from FROM future_setting_revisions WHERE kind = '${kind}'
    ) d ON d.tenant_id = h.tenant_id AND d.owner = h.${headerKey}
    LEFT JOIN ${detail} v ON v.tenant_id = d.tenant_id AND v.${key} = d.owner AND v.effective_from = d.effective_from
    LEFT JOIN future_setting_revisions o ON o.tenant_id = d.tenant_id AND o.kind = '${kind}' AND o.aggregate_id = d.owner AND o.effective_from = d.effective_from
      AND o.revision_no = (SELECT MAX(x.revision_no) FROM future_setting_revisions x WHERE x.tenant_id = o.tenant_id AND x.kind = o.kind AND x.aggregate_id = o.aggregate_id AND x.effective_from = o.effective_from)
    WHERE h.tenant_id = ? AND h.${headerKey} = ? AND (o.operation IS NULL OR o.operation <> 'cancel') ORDER BY d.effective_from`,
    [id],
  );
  return rows.map((row) => {
    const merged: Row = Object.assign({}, row, { tenant_id: row.future_tenant, effective_from: row.resolved_date });
    if (row.future_payload !== null) {
      const payload = object(JSON.parse(str(row, "future_payload")));
      const expected = columns.split(" ");
      if (
        Object.keys(payload).length !== expected.length ||
        expected.some((column) => !Object.hasOwn(payload, column)) ||
        Object.values(payload).some(
          (v) => v !== null && typeof v !== "string" && (typeof v !== "number" || !Number.isSafeInteger(v)),
        ) ||
        payload.tenant_id !== row.future_tenant ||
        payload[key] !== row.future_owner ||
        payload.effective_from !== row.resolved_date
      )
        throw new Error("future_setting_payload_invalid");
      Object.assign(merged, payload);
    }
    return merged;
  });
}

/** Header CAS and this append commit atomically; original detail rows remain immutable. */
export function appendFutureSetting(
  c: RepositoryContext,
  tenant: TenantId,
  detail: FutureDetail,
  owner: string,
  target: string,
  payload: Values | null,
  at: Timestamp,
  meta?: FutureSettingCorrection,
): void {
  if (meta && (meta.reason.trim().length < 1 || meta.reason.length > 1000))
    throw new Error("future_setting_reason_invalid");
  const kind = futureDetails[detail].kind;
  c.stage(
    tenant,
    `INSERT INTO future_setting_revisions
    (tenant_id,kind,aggregate_id,effective_from,revision_no,operation,payload,reason,actor_user_id,recorded_at)
    SELECT ?,?,?,?,COALESCE(MAX(revision_no),0)+1,?,?,?,?,? FROM future_setting_revisions
    WHERE tenant_id=? AND kind=? AND aggregate_id=? AND effective_from=?`,
    [
      tenant.value,
      kind,
      owner,
      target,
      meta ? (payload ? "replace" : "cancel") : "append",
      payload ? JSON.stringify(payload) : null,
      meta?.reason.trim() ?? null,
      meta?.by.value ?? null,
      at.value,
      tenant.value,
      kind,
      owner,
      target,
    ],
  );
}

// 集約の寿命にだけ追従する。別の作業単位で読み込んだ集約も更新できる。
const prefixes = new WeakMap<object, readonly string[]>();
export function remember<T extends object>(entity: T, rows: readonly Values[]): T {
  prefixes.set(
    entity,
    rows.map((r) => JSON.stringify(r)),
  );
  return entity;
}
/** 永続化済みの接頭辞を変えず、増えた子だけを追記する。 */
export function additions(entity: object, rows: readonly Values[]): readonly Values[] {
  const prefix = prefixes.get(entity);
  if (!prefix) throw new Error("update requires an aggregate loaded from a repository");
  if (rows.length < prefix.length || prefix.some((r, i) => r !== JSON.stringify(rows[i])))
    throw new Error("persisted history cannot be rewritten");
  return rows.slice(prefix.length);
}

/** A correction may change only its explicit target, never another persisted date. */
export function correctedRow(entity: object, rows: readonly Values[], target: CalendarDate): Values | null {
  const prefix = prefixes.get(entity);
  if (!prefix) throw new Error("correction requires an aggregate loaded from a repository");
  const original = prefix.map((value) => object(JSON.parse(value)));
  if (
    original.filter((row) => row.effective_from === target.value).length !== 1 ||
    rows.filter((row) => row.effective_from === target.value).length > 1 ||
    JSON.stringify(original.filter((row) => row.effective_from !== target.value)) !==
      JSON.stringify(rows.filter((row) => row.effective_from !== target.value))
  )
    throw new Error("correction may change only its target history");
  return rows.find((row) => row.effective_from === target.value) ?? null;
}
