import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, primaryKey, foreignKey, check } from "drizzle-orm/sqlite-core";

import { agreements36 } from "./business-schema.ts";
import { tenants, employees } from "./platform-schema.ts";
export const idempotencyKeys = sqliteTable(
  "idempotency_keys",
  {
    tenantId: text("tenant_id").notNull(),
    userId: text("user_id").notNull(),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    response: text("response").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.userId, t.key] }),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    check("idempotency_keys_key", sql`length(key) BETWEEN 1 AND 128 AND key NOT GLOB '*[^A-Za-z0-9._:-]*'`),
    check(
      "idempotency_keys_user",
      sql`length(user_id) = 36 AND substr(user_id,9,1) = '-' AND substr(user_id,14,1) = '-' AND substr(user_id,19,1) = '-' AND substr(user_id,24,1) = '-' AND length(replace(user_id,'-','')) = 32 AND replace(user_id,'-','') NOT GLOB '*[^0-9a-f]*'`,
    ),
    check("idempotency_keys_hash", sql`length(request_hash) = 64 AND request_hash NOT GLOB '*[^0-9a-f]*'`),
    check("idempotency_keys_response", sql`length(response) BETWEEN 2 AND 8192 AND json_type(response) = 'object'`),
    check(
      "idempotency_keys_created_at",
      sql`created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT)`,
    ),
  ],
);

/** 業務データの変更世代。監査封印とは分ける。 */
export const dataRevisions = sqliteTable(
  "data_revisions",
  {
    tenantId: text("tenant_id")
      .primaryKey()
      .references(() => tenants.id),
    version: integer("version").notNull().default(1),
  },
  (t) => [check("data_revisions_version", sql`${t.version} >= 1`)],
);

export const operationalAlerts = sqliteTable(
  "operational_alerts",
  {
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    alertKey: text("alert_key").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.alertKey] })],
);

export const absenceRecords = sqliteTable(
  "absence_records",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    unit: text("unit").notNull(),
    secondsPerDay: integer("seconds_per_day"),
    policy: text("policy").notNull(),
    reviewedBy: text("reviewed_by").notNull(),
    reviewedAt: integer("reviewed_at").notNull(),
    cancelledAt: integer("cancelled_at"),
  },
  (t) => [
    foreignKey({ columns: [t.tenantId, t.employeeId], foreignColumns: [employees.tenantId, employees.id] }),
    check("absence_records_period", sql`start_date <= end_date`),
    check(
      "absence_records_unit",
      sql`(unit = 'day' AND seconds_per_day IS NULL) OR (unit = 'hours' AND seconds_per_day BETWEEN 3600 AND 86400 AND seconds_per_day % 3600 = 0)`,
    ),
    check(
      "absence_records_times",
      sql`reviewed_at BETWEEN 0 AND 253402300799 AND (cancelled_at IS NULL OR cancelled_at >= reviewed_at)`,
    ),
  ],
);

export const schemaVersion = sqliteTable(
  "schema_version",
  { id: integer("id").primaryKey(), version: integer("version").notNull() },
  (t) => [check("schema_version_one", sql`${t.id} = 1 AND ${t.version} >= 1`)],
);

/** Original histories are immutable; effective history is an append-only projection. */
export const futureSettingRevisions = sqliteTable(
  "future_setting_revisions",
  {
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    kind: text("kind").notNull(),
    aggregateId: text("aggregate_id").notNull(),
    effectiveFrom: text("effective_from").notNull(),
    revisionNo: integer("revision_no").notNull(),
    operation: text("operation").notNull(),
    payload: text("payload"),
    reason: text("reason"),
    actorUserId: text("actor_user_id"),
    recordedAt: integer("recorded_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.kind, t.aggregateId, t.effectiveFrom, t.revisionNo] }),
    check(
      "future_setting_identity",
      sql`(length(aggregate_id)=36 AND substr(aggregate_id,9,1)='-' AND substr(aggregate_id,14,1)='-' AND substr(aggregate_id,19,1)='-' AND substr(aggregate_id,24,1)='-' AND length(replace(aggregate_id,'-',''))=32 AND replace(aggregate_id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE AND (actor_user_id IS NULL OR (length(actor_user_id)=36 AND substr(actor_user_id,9,1)='-' AND substr(actor_user_id,14,1)='-' AND substr(actor_user_id,19,1)='-' AND substr(actor_user_id,24,1)='-' AND length(replace(actor_user_id,'-',''))=32 AND replace(actor_user_id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE)`,
    ),
    check(
      "future_setting_date",
      sql`(effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND substr(effective_from,1,4) BETWEEN '0001' AND '9999' AND date(effective_from,'+0 days')=effective_from) IS TRUE`,
    ),
    check(
      "future_setting_integers",
      sql`revision_no BETWEEN 1 AND 9007199254740991 AND revision_no=CAST(revision_no AS BIGINT) AND recorded_at=CAST(recorded_at AS BIGINT)`,
    ),
    check("future_setting_kind", sql`kind IN ('system','assignment','rule','calendar')`),
    check("future_setting_revision", sql`revision_no >= 1 AND recorded_at BETWEEN 0 AND 253402300799`),
    check(
      "future_setting_operation",
      sql`(operation = 'append' AND payload IS NOT NULL AND reason IS NULL AND actor_user_id IS NULL) OR (operation = 'replace' AND payload IS NOT NULL AND reason IS NOT NULL AND actor_user_id IS NOT NULL) OR (operation = 'cancel' AND payload IS NULL AND reason IS NOT NULL AND actor_user_id IS NOT NULL)`,
    ),
    check("future_setting_reason", sql`reason IS NULL OR length(trim(reason)) BETWEEN 1 AND 1000`),
    check(
      "future_setting_payload",
      sql`payload IS NULL OR (length(payload) <= 65536 AND json_valid(payload) AND json_type(payload) = 'object')`,
    ),
  ],
);

/** Immutable, tenant-scoped revisions of company-specific agreement conditions. */
export const agreementConditions = sqliteTable(
  "agreement_conditions",
  {
    tenantId: text("tenant_id").notNull(),
    agreementId: text("agreement_id").notNull(),
    version: integer("version").notNull(),
    conditions: text("conditions").notNull(),
    reference: text("reference").notNull(),
    reason: text("reason").notNull(),
    recordedAt: integer("recorded_at").notNull(),
    recordedBy: text("recorded_by").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.agreementId, t.version] }),
    foreignKey({ columns: [t.tenantId, t.agreementId], foreignColumns: [agreements36.tenantId, agreements36.id] }),
    check(
      "agreement_conditions_version",
      sql`version BETWEEN 1 AND 9007199254740991 AND version=CAST(version AS BIGINT)`,
    ),
    check(
      "agreement_conditions_time",
      sql`recorded_at BETWEEN 0 AND 253402300799 AND recorded_at=CAST(recorded_at AS BIGINT)`,
    ),
    check(
      "agreement_conditions_actor",
      sql`(length(recorded_by)=36 AND substr(recorded_by,9,1)='-' AND substr(recorded_by,14,1)='-' AND substr(recorded_by,19,1)='-' AND substr(recorded_by,24,1)='-' AND length(replace(recorded_by,'-',''))=32 AND replace(recorded_by,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE`,
    ),
    check(
      "agreement_conditions_reference",
      sql`length(trim(reference)) BETWEEN 1 AND 1000 AND length(reference) <= 1000`,
    ),
    check("agreement_conditions_reason", sql`length(trim(reason)) BETWEEN 1 AND 1000 AND length(reason) <= 1000`),
    check(
      "agreement_conditions_json",
      sql`(length(conditions) <= 1048576 AND json_valid(conditions) AND json_type(conditions)='object' AND json_type(conditions,'$.employeeIds') IN ('array','null')) IS TRUE`,
    ),
  ],
);
