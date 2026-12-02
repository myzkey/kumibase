import { sql } from "drizzle-orm";
import { pgTable, text, bigint, integer, primaryKey, foreignKey, check } from "drizzle-orm/pg-core";

import { agreements36 } from "./business-schema.ts";
import { tenants, employees } from "./platform-schema.ts";
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    tenantId: text("tenant_id").notNull(),
    userId: text("user_id").notNull(),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    response: text("response").notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.userId, t.key] }),
    foreignKey({ columns: [t.tenantId], foreignColumns: [tenants.id] }),
    check("idempotency_keys_key", sql`char_length(key) BETWEEN 1 AND 128 AND key ~ '^[A-Za-z0-9._:-]+$'`),
    check("idempotency_keys_user", sql`user_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'`),
    check("idempotency_keys_hash", sql`char_length(request_hash) = 64 AND request_hash ~ '^[0-9a-f]+$'`),
    check(
      "idempotency_keys_response",
      sql`char_length(response) BETWEEN 2 AND 8192 AND jsonb_typeof(response::jsonb) = 'object'`,
    ),
    check(
      "idempotency_keys_created_at",
      sql`created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT)`,
    ),
  ],
);

/** 業務データの変更世代。監査封印とは分ける。 */
export const dataRevisions = pgTable(
  "data_revisions",
  {
    tenantId: text("tenant_id")
      .primaryKey()
      .references(() => tenants.id),
    version: bigint("version", { mode: "number" }).notNull().default(1),
  },
  (t) => [check("data_revisions_version", sql`${t.version} >= 1`)],
);

export const operationalAlerts = pgTable(
  "operational_alerts",
  {
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    alertKey: text("alert_key").notNull(),
    createdAt: bigint("created_at", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.alertKey] })],
);

export const absenceRecords = pgTable(
  "absence_records",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").notNull(),
    employeeId: text("employee_id").notNull(),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    unit: text("unit").notNull(),
    secondsPerDay: bigint("seconds_per_day", { mode: "number" }),
    policy: text("policy").notNull(),
    reviewedBy: text("reviewed_by").notNull(),
    reviewedAt: bigint("reviewed_at", { mode: "number" }).notNull(),
    cancelledAt: bigint("cancelled_at", { mode: "number" }),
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

export const schemaVersion = pgTable(
  "schema_version",
  { id: integer("id").primaryKey(), version: integer("version").notNull() },
  (t) => [check("schema_version_one", sql`${t.id} = 1 AND ${t.version} >= 1`)],
);

/** Original histories are immutable; effective history is an append-only projection. */
export const futureSettingRevisions = pgTable(
  "future_setting_revisions",
  {
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id),
    kind: text("kind").notNull(),
    aggregateId: text("aggregate_id").notNull(),
    effectiveFrom: text("effective_from").notNull(),
    revisionNo: bigint("revision_no", { mode: "number" }).notNull(),
    operation: text("operation").notNull(),
    payload: text("payload"),
    reason: text("reason"),
    actorUserId: text("actor_user_id"),
    recordedAt: bigint("recorded_at", { mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.kind, t.aggregateId, t.effectiveFrom, t.revisionNo] }),
    check(
      "future_setting_identity",
      sql`(aggregate_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE AND (actor_user_id IS NULL OR (actor_user_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE)`,
    ),
    check(
      "future_setting_date",
      sql`(effective_from ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND substring(effective_from,1,4) BETWEEN '0001' AND '9999' AND to_char(effective_from::date,'YYYY-MM-DD')=effective_from) IS TRUE`,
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
    check("future_setting_reason", sql`reason IS NULL OR char_length(trim(reason)) BETWEEN 1 AND 1000`),
    check(
      "future_setting_payload",
      sql`payload IS NULL OR (octet_length(payload) <= 65536 AND jsonb_typeof(payload::jsonb) = 'object')`,
    ),
  ],
);

/** Immutable, tenant-scoped revisions of company-specific agreement conditions. */
export const agreementConditions = pgTable(
  "agreement_conditions",
  {
    tenantId: text("tenant_id").notNull(),
    agreementId: text("agreement_id").notNull(),
    version: bigint("version", { mode: "number" }).notNull(),
    conditions: text("conditions").notNull(),
    reference: text("reference").notNull(),
    reason: text("reason").notNull(),
    recordedAt: bigint("recorded_at", { mode: "number" }).notNull(),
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
      sql`(recorded_by ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE`,
    ),
    check(
      "agreement_conditions_reference",
      sql`char_length(trim(reference)) BETWEEN 1 AND 1000 AND char_length(reference) <= 1000`,
    ),
    check(
      "agreement_conditions_reason",
      sql`char_length(trim(reason)) BETWEEN 1 AND 1000 AND char_length(reason) <= 1000`,
    ),
    check(
      "agreement_conditions_json",
      sql`(octet_length(conditions) <= 1048576 AND jsonb_typeof(conditions::jsonb)='object' AND jsonb_typeof(conditions::jsonb->'employeeIds') IN ('array','null')) IS TRUE`,
    ),
  ],
);
