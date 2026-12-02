import { createHash } from "node:crypto";
import { existsSync, openSync, closeSync, readFileSync, writeFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

import { Agreement36Id, CalculationManifest } from "@kumibase/attendance-domain";
import { migratePostgres, toPgPlaceholders } from "@kumibase/db-postgres";
import { DATABASE_SCHEMA_VERSION, createSqlUnitOfWorkFactory, type Row, type SqlExecutor } from "@kumibase/db-sql";
import { openSqlite } from "@kumibase/db-sqlite/node";
import { createPlatform } from "@kumibase/platform-application";
import { TenantId, EmployeeId, WorkplaceId } from "@kumibase/platform-domain";
import pg from "pg";

import { personnelCipherFromConfig } from "./personnel-key.ts";
import { tokenHashVerifier } from "./token-verifier.ts";

const MAX_BYTES = 256 * 1024 * 1024;
const EXCLUDED = new Set([
  "account",
  "session",
  "two_factor",
  "verification",
  "rate_limit",
  "tx_guard",
  "schema_version",
  "d1_migrations",
  "__drizzle_migrations",
]);
const JSON_COLUMNS = new Set([
  "roles",
  "data",
  "totals",
  "policy",
  "response",
  "fixed_weekdays",
  "hourly_leave_agreement",
  "payload",
  "conditions",
]);
type Value = string | number | boolean | null | Value[] | { [key: string]: Value };
type DataRow = Record<string, Value>;
type Encoding = "plain" | "json" | "seconds" | "milliseconds";
type Column = { name: string; type: string; encoding: Encoding; primary: number };
type Table = { name: string; columns: Column[]; parents: string[] };
type Manifest = {
  format: "kumibase-portable";
  version: 1;
  schemaVersion: number;
  createdAt: string;
  source: "sqlite" | "postgres";
  credentials: "excluded";
  tenantIds: string[];
  auditHeads: { tenantId: string; seq: number; hash: string }[];
  tables: { name: string; columns: string[]; count: number; sha256: string }[];
};
type Connection = {
  kind: "sqlite" | "postgres";
  read(sql: string, params?: readonly unknown[]): Promise<Row[]>;
  run(sql: string, params?: readonly unknown[]): Promise<void>;
  tables(): Promise<Table[]>;
  begin(write: boolean): Promise<void>;
  commit(): Promise<void>;
  rollback(): Promise<void>;
  close(): Promise<void>;
};
const quote = (name: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error("archive_invalid_identifier");
  return `"${name}"`;
};
const hash = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const stringValue = (value: unknown): string => {
  if (typeof value !== "string") throw new Error("archive_string_required");
  return value;
};
const scalar = (v: unknown): Value => {
  if (v === null || typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v)))
    return v;
  throw new Error("archive_invalid_value");
};
const object = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("archive_invalid_object");
  return Object.fromEntries(Object.entries(v));
};
const encoding = (table: string, name: string): Encoding =>
  JSON_COLUMNS.has(name)
    ? "json"
    : name.endsWith("_at") || name === "at"
      ? table === "user"
        ? "milliseconds"
        : "seconds"
      : "plain";
const bundledMigrations = (kind: "sqlite" | "postgres") => {
  const p = join(import.meta.dirname, "..", "migrations", kind === "sqlite" ? "sqlite" : "pg");
  return existsSync(p) ? p : undefined;
};

async function connect(url: string, initialize: boolean): Promise<Connection> {
  if (/^postgres(ql)?:/.test(url)) {
    const pool = new pg.Pool({ connectionString: url, max: 1 });
    if (initialize) {
      try {
        const existing = await pool.query<{ name: string }>(
          "SELECT table_name AS name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'",
        );
        for (const table of existing.rows)
          if (!["schema_version", "tx_guard", "__drizzle_migrations", "d1_migrations"].includes(table.name)) {
            const n = await pool.query<{ n: string }>(`SELECT count(*) AS n FROM ${quote(table.name)}`);
            if (Number(n.rows[0]?.n) !== 0) throw new Error("archive_target_must_be_empty");
          }
        await migratePostgres(pool, bundledMigrations("postgres"));
      } catch (error) {
        await pool.end();
        throw error;
      }
    }
    const client = await pool.connect();
    const read = async (sql: string, params: readonly unknown[] = []) =>
      (await client.query<Row>(toPgPlaceholders(sql), [...params])).rows;
    return {
      kind: "postgres",
      read,
      async run(sql, params = []) {
        await read(sql, params);
      },
      async begin(write) {
        await client.query(write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        await client.query("SET LOCAL row_security=off");
      },
      async commit() {
        await client.query("COMMIT");
      },
      async rollback() {
        await client.query("ROLLBACK");
      },
      async close() {
        client.release();
        await pool.end();
      },
      async tables() {
        const columns = await read(
          "SELECT c.table_name,c.column_name,c.udt_name,COALESCE(k.ordinal_position,0) AS pk FROM information_schema.columns c LEFT JOIN (SELECT ku.table_name,ku.column_name,ku.ordinal_position FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage ku ON ku.constraint_name=tc.constraint_name AND ku.constraint_schema=tc.constraint_schema WHERE tc.constraint_type='PRIMARY KEY' AND tc.table_schema='public') k ON k.table_name=c.table_name AND k.column_name=c.column_name WHERE c.table_schema='public' ORDER BY c.table_name,c.ordinal_position",
        );
        const foreign = await read(
          "SELECT tc.table_name AS child,cu.table_name AS parent FROM information_schema.table_constraints tc JOIN information_schema.constraint_column_usage cu ON cu.constraint_name=tc.constraint_name AND cu.constraint_schema=tc.constraint_schema WHERE tc.constraint_type='FOREIGN KEY' AND tc.table_schema='public'",
        );
        const groups = new Map<string, Table>();
        for (const c of columns) {
          const name = stringValue(c.table_name);
          if (EXCLUDED.has(name)) continue;
          const table = groups.get(name) ?? { name, columns: [], parents: [] };
          table.columns.push({
            name: stringValue(c.column_name),
            type: stringValue(c.udt_name),
            encoding: encoding(name, stringValue(c.column_name)),
            primary: Number(c.pk),
          });
          groups.set(name, table);
        }
        for (const f of foreign) {
          const t = groups.get(stringValue(f.child));
          if (t && groups.has(stringValue(f.parent)) && !t.parents.includes(stringValue(f.parent)))
            t.parents.push(stringValue(f.parent));
        }
        return [...groups.values()];
      },
    };
  }
  if (!url.startsWith("file:")) throw new Error("portable_archive_requires_file_or_postgres_url");
  const path = url.slice(5);
  if (!initialize && !existsSync(path)) throw new Error("database_does_not_exist");
  const db = openSqlite(path);
  if (initialize) {
    try {
      for (const table of db.client
        .prepare<[], { name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
        .all())
        if (!["schema_version", "tx_guard", "__drizzle_migrations", "d1_migrations"].includes(table.name)) {
          const n = db.client.prepare<[], { n: number }>(`SELECT count(*) AS n FROM ${quote(table.name)}`).get();
          if (n?.n !== 0) throw new Error("archive_target_must_be_empty");
        }
      db.migrate(bundledMigrations("sqlite"));
    } catch (error) {
      db.close();
      throw error;
    }
  }
  return {
    kind: "sqlite",
    async read(sql, params = []) {
      return db.client.prepare<unknown[], Row>(sql).all(...params);
    },
    async run(sql, params = []) {
      db.client.prepare(sql).run(...params);
    },
    async begin(write) {
      db.client.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
    },
    async commit() {
      db.client.exec("COMMIT");
    },
    async rollback() {
      db.client.exec("ROLLBACK");
    },
    async close() {
      db.close();
    },
    async tables() {
      const names = db.client
        .prepare<[], { name: string }>(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all()
        .map((r) => r.name)
        .filter((n) => !EXCLUDED.has(n));
      return names.map((name) => ({
        name,
        columns: db.client
          .prepare<[], { name: string; type: string; pk: number }>(`PRAGMA table_info(${quote(name)})`)
          .all()
          .map((c) => ({ name: c.name, type: c.type, encoding: encoding(name, c.name), primary: c.pk })),
        parents: [
          ...new Set(
            db.client
              .prepare<[], { table: string }>(`PRAGMA foreign_key_list(${quote(name)})`)
              .all()
              .map((r) => r.table),
          ),
        ],
      }));
    },
  };
}

function tar(files: Map<string, Buffer>): Buffer {
  const chunks: Buffer[] = [];
  let size = 1024;
  for (const [name, data] of files) {
    const header = Buffer.alloc(512);
    header.write(name, 0, 100, "utf8");
    header.write("0000600\0", 100, 8, "ascii");
    header.write("0000000\0", 108, 8, "ascii");
    header.write("0000000\0", 116, 8, "ascii");
    header.write(data.length.toString(8).padStart(11, "0") + "\0", 124, 12, "ascii");
    header.fill(32, 148, 156);
    header[156] = 48;
    header.write("ustar\0", 257, 6, "ascii");
    header.write("00", 263, 2, "ascii");
    const checksum = header.reduce((n, b) => n + b, 0);
    header.write(checksum.toString(8).padStart(6, "0") + "\0 ", 148, 8, "ascii");
    const padding = Buffer.alloc((512 - (data.length % 512)) % 512);
    size += 512 + data.length + padding.length;
    if (size > MAX_BYTES) throw new Error("archive_too_large");
    chunks.push(header, data, padding);
  }
  return Buffer.concat([...chunks, Buffer.alloc(1024)]);
}
function untar(bytes: Buffer): Map<string, Buffer> {
  if (bytes.length > MAX_BYTES || bytes.length % 512 !== 0) throw new Error("archive_invalid_tar");
  const files = new Map<string, Buffer>();
  for (let at = 0; at + 512 <= bytes.length;) {
    const header = bytes.subarray(at, at + 512);
    if (header.every((b) => b === 0)) {
      if (bytes.subarray(at).some((b) => b !== 0)) throw new Error("archive_trailing_data");
      break;
    }
    const name = header.subarray(0, 100).toString("utf8").replace(/\0.*$/s, "");
    if (
      !/^(manifest\.json|tables\/[a-z_][a-z0-9_]*\.ndjson)$/.test(name) ||
      files.has(name) ||
      files.size > 128 ||
      header[156] !== 48 ||
      header.subarray(345, 500).some((b) => b !== 0) ||
      header.subarray(257, 263).toString("ascii") !== "ustar\0"
    )
      throw new Error("archive_invalid_path_or_type");
    const digits = header.subarray(124, 136).toString("ascii").replace(/\0.*$/s, "").trim();
    if (!/^[0-7]+$/.test(digits)) throw new Error("archive_invalid_size");
    const length = parseInt(digits, 8);
    const expected = parseInt(header.subarray(148, 156).toString("ascii").trim(), 8);
    const copy = Buffer.from(header);
    copy.fill(32, 148, 156);
    if (copy.reduce((n, b) => n + b, 0) !== expected || at + 512 + length > bytes.length)
      throw new Error("archive_invalid_checksum");
    files.set(name, bytes.subarray(at + 512, at + 512 + length));
    at += 512 + Math.ceil(length / 512) * 512;
  }
  return files;
}
function canonicalRow(row: Row, table: Table): DataRow {
  const result: DataRow = {};
  for (const col of [...table.columns].toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    let value = row[col.name];
    if (value === undefined) throw new Error("archive_missing_column");
    if (value !== null && col.encoding === "json") {
      if (typeof value !== "string") throw new Error("archive_invalid_json");
      const parsed: unknown = JSON.parse(value);
      result[col.name] = JSON.parse(JSON.stringify(parsed));
      continue;
    }
    if (value !== null && (col.encoding === "seconds" || col.encoding === "milliseconds")) {
      const numeric = typeof value === "string" ? Number(value) : value;
      if (typeof numeric !== "number" || !Number.isSafeInteger(numeric)) throw new Error("archive_invalid_timestamp");
      result[col.name] = new Date(numeric * (col.encoding === "seconds" ? 1000 : 1)).toISOString();
      continue;
    }
    if (value !== null && ["int8", "int4", "int2", "numeric"].includes(col.type) && typeof value === "string") {
      value = Number(value);
      if (!Number.isSafeInteger(value)) throw new Error("archive_unsafe_integer");
    }
    if (typeof value === "boolean") value = Number(value);
    if (table.name === "user" && col.name === "two_factor_enabled") value = 0;
    result[col.name] = scalar(value);
  }
  return result;
}
async function rowsFor(db: Connection, table: Table): Promise<DataRow[]> {
  const columns = table.columns.map((c) =>
    db.kind === "postgres" && ["timestamp", "timestamptz"].includes(c.type)
      ? `(extract(epoch FROM ${quote(c.name)}${c.type === "timestamp" ? " AT TIME ZONE 'UTC'" : ""})*1000)::bigint AS ${quote(c.name)}`
      : quote(c.name),
  );
  const rows = (await db.read(`SELECT ${columns.join(",")} FROM ${quote(table.name)}`)).map((r) =>
    canonicalRow(r, table),
  );
  return rows.toSorted((a, b) => {
    const x = JSON.stringify(a),
      y = JSON.stringify(b);
    return x < y ? -1 : x > y ? 1 : 0;
  });
}
function serialize(rows: DataRow[]): Buffer {
  return Buffer.from(rows.map((r) => JSON.stringify(r) + "\n").join(""), "utf8");
}
function valueFor(row: DataRow, col: Column, kind: Connection["kind"]): string | number | boolean | null {
  const value = row[col.name];
  if (value === null) return null;
  if (col.encoding === "json") return JSON.stringify(value);
  if (col.encoding === "seconds" || col.encoding === "milliseconds") {
    if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value))
      throw new Error("archive_invalid_timestamp");
    const ms = Date.parse(value);
    if (!Number.isSafeInteger(ms) || new Date(ms).toISOString() !== value) throw new Error("archive_invalid_timestamp");
    if (kind === "postgres" && ["timestamp", "timestamptz"].includes(col.type)) return value;
    if (col.encoding === "seconds" && ms % 1000 !== 0) throw new Error("archive_fractional_seconds");
    return col.encoding === "seconds" ? ms / 1000 : ms;
  }
  if (kind === "postgres" && col.type === "bool") {
    if (value !== 0 && value !== 1) throw new Error("archive_invalid_boolean");
    return value === 1;
  }
  const v = scalar(value);
  if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean" && v !== null)
    throw new Error("archive_invalid_scalar");
  return v;
}
function tableOrder(tables: Table[]): Table[] {
  const pending = [...tables],
    done = new Set<string>(),
    result: Table[] = [];
  while (pending.length) {
    const index = pending.findIndex((t) =>
      [
        ...t.parents,
        ...(t.name === "agreement_conditions" ? ["employees"] : []),
        ...(t.name === "future_setting_revisions"
          ? [
              "work_systems",
              "work_system_versions",
              "attendance_assignment_histories",
              "attendance_assignments",
              "work_rule_histories",
              "work_rules",
              "holiday_calendar_histories",
              "holiday_calendars",
            ]
          : []),
      ].every((p) => p === t.name || !tables.some((v) => v.name === p) || done.has(p)),
    );
    if (index < 0) throw new Error("archive_table_dependency_cycle");
    const [next] = pending.splice(index, 1);
    result.push(next!);
    done.add(next!.name);
  }
  return result;
}
function rowOrder(table: Table, rows: DataRow[]): DataRow[] {
  const keys = table.columns
    .filter((c) => c.primary > 0)
    .toSorted((a, b) => a.primary - b.primary)
    .map((c) => c.name);
  const sorted = [...rows].toSorted((a, b) => {
    for (const k of keys) {
      const x = a[k],
        y = b[k];
      if (x === y) continue;
      if (typeof x === "number" && typeof y === "number") return x - y;
      return stringValue(x) < stringValue(y) ? -1 : 1;
    }
    return 0;
  });
  const selfReferences: Readonly<Record<string, string>> = {
    departments: "parent_id",
    punch_events: "supersedes_id",
    shift_assignments: "superseded_by",
  };
  const self = selfReferences[table.name];
  if (!self) return sorted;
  const pending = [...sorted],
    done = new Set<Value>(),
    result: DataRow[] = [];
  while (pending.length) {
    const index = pending.findIndex((r) => r[self] === null || done.has(r[self]!));
    if (index < 0) throw new Error("archive_row_dependency_cycle");
    const [next] = pending.splice(index, 1);
    result.push(next!);
    done.add(next!.id!);
  }
  return result;
}
async function verifyData(db: Connection): Promise<void> {
  const executor: SqlExecutor = {
    async read(_scope, sql, params) {
      return db.read(sql, params);
    },
    async commit() {
      throw new Error("archive_read_only_verifier");
    },
  };
  const uow = createSqlUnitOfWorkFactory(executor),
    platform = createPlatform({
      tokenHashes: tokenHashVerifier,
      uow,
      clock: { now: () => 0 },
      ids: { next: () => crypto.randomUUID() },
      auth: {
        async createPasswordUser() {
          throw new Error("archive_auth_disabled");
        },
      },
      mail: {
        configured: false,
        async send() {
          throw new Error("archive_mail_disabled");
        },
      },
      config: { baseUrl: "http://localhost", tenancy: "multi", setupTokenHash: null },
    });
  for (const tenant of await uow.begin().tenants.listAll()) {
    if (!(await platform.audit.verify(tenant.id.value)).ok) throw new Error("archive_audit_chain_invalid");
    const tx = uow.begin();
    await tx.workSystems.listByTenant(tenant.id);
    for (const row of await db.read("SELECT id FROM agreements36 WHERE tenant_id=?", [tenant.id.value]))
      await tx.agreementConditions.history(tenant.id, Agreement36Id.of(stringValue(row.id)));
    for (const row of await db.read("SELECT employee_id FROM attendance_assignment_histories WHERE tenant_id=?", [
      tenant.id.value,
    ]))
      await tx.attendanceAssignments.findByEmployee(tenant.id, EmployeeId.of(stringValue(row.employee_id)));
    for (const row of await db.read("SELECT workplace_id FROM work_rule_histories WHERE tenant_id=?", [
      tenant.id.value,
    ]))
      await tx.workRules.findByWorkplace(tenant.id, WorkplaceId.of(stringValue(row.workplace_id)));
    for (const row of await db.read("SELECT workplace_id FROM holiday_calendar_histories WHERE tenant_id=?", [
      tenant.id.value,
    ]))
      await tx.holidayCalendars.findByWorkplace(tenant.id, WorkplaceId.of(stringValue(row.workplace_id)));
  }
  for (const row of await db.read("SELECT totals FROM closing_results")) {
    const raw = object(JSON.parse(stringValue(row.totals)));
    if (raw.manifest) await CalculationManifest.fromJSON(raw.manifest).verifyInput();
  }
}

export async function exportPortable(url: string, path: string): Promise<void> {
  const db = await connect(url, false);
  let active = false;
  try {
    await db.begin(false);
    active = true;
    const version = await db.read("SELECT version FROM schema_version WHERE id=1");
    if (Number(version[0]?.version) !== DATABASE_SCHEMA_VERSION) throw new Error("archive_schema_mismatch");
    await verifyData(db);
    const tables = await db.tables(),
      files = new Map<string, Buffer>(),
      manifest: Manifest = {
        format: "kumibase-portable",
        version: 1,
        schemaVersion: DATABASE_SCHEMA_VERSION,
        createdAt: new Date().toISOString(),
        source: db.kind,
        credentials: "excluded",
        tenantIds: [],
        auditHeads: [],
        tables: [],
      };
    let size = 0;
    for (const table of tables) {
      const rows = await rowsFor(db, table),
        bytes = serialize(rows);
      size += bytes.length;
      if (size > MAX_BYTES) throw new Error("archive_too_large");
      files.set(`tables/${table.name}.ndjson`, bytes);
      manifest.tables.push({
        name: table.name,
        columns: table.columns.map((c) => c.name).toSorted(),
        count: rows.length,
        sha256: hash(bytes),
      });
      if (table.name === "tenants") manifest.tenantIds = rows.map((r) => stringValue(r.id)).toSorted();
      if (table.name === "audit_heads")
        manifest.auditHeads = rows.map((r) => ({
          tenantId: stringValue(r.tenant_id),
          seq: Number(r.seq),
          hash: stringValue(r.hash),
        }));
    }
    await db.commit();
    active = false;
    files.set("manifest.json", Buffer.from(JSON.stringify(manifest)));
    const payload = tar(files),
      fd = openSync(path, "wx", 0o600);
    try {
      writeFileSync(fd, payload);
    } catch (error) {
      rmSync(path, { force: true });
      throw error;
    } finally {
      closeSync(fd);
    }
  } finally {
    if (active) await db.rollback();
    await db.close();
  }
}

export async function importPortable(
  url: string,
  path: string,
  options: { personnelKey?: string } = {},
): Promise<void> {
  if (statSync(path).size > MAX_BYTES) throw new Error("archive_too_large");
  const files = untar(readFileSync(path)),
    manifestFile = files.get("manifest.json");
  if (!manifestFile || manifestFile.length > 1_000_000) throw new Error("archive_manifest_missing");
  const raw = object(JSON.parse(manifestFile.toString("utf8")));
  if (
    raw.format !== "kumibase-portable" ||
    raw.version !== 1 ||
    raw.schemaVersion !== DATABASE_SCHEMA_VERSION ||
    raw.credentials !== "excluded" ||
    !Array.isArray(raw.tables) ||
    !Array.isArray(raw.tenantIds) ||
    raw.tenantIds.some(
      (t) => typeof t !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(t),
    )
  )
    throw new Error("archive_manifest_invalid");
  const records = new Map<string, { rows: DataRow[]; columns: string[]; sha256: string }>(),
    tenantIds = new Set<string>(raw.tenantIds.map((id: unknown) => stringValue(id)));
  for (const entry of raw.tables) {
    const meta = object(entry);
    if (
      typeof meta.name !== "string" ||
      EXCLUDED.has(meta.name) ||
      records.has(meta.name) ||
      !Array.isArray(meta.columns) ||
      meta.columns.some((c) => typeof c !== "string") ||
      typeof meta.count !== "number" ||
      typeof meta.sha256 !== "string"
    )
      throw new Error("archive_table_invalid");
    const bytes = files.get(`tables/${meta.name}.ndjson`);
    if (!bytes || hash(bytes) !== meta.sha256) throw new Error("archive_table_hash_mismatch");
    const columns: string[] = [];
    for (const col of meta.columns) {
      if (typeof col !== "string") throw new Error("archive_table_invalid");
      columns.push(col);
    }
    const lines = bytes.toString("utf8").split("\n").filter(Boolean);
    if (lines.length !== meta.count) throw new Error("archive_row_count_mismatch");
    const rows: DataRow[] = lines.map((line) => {
      if (Buffer.byteLength(line) > 4 * 1024 * 1024) throw new Error("archive_row_too_large");
      const row = object(JSON.parse(line));
      if (Object.keys(row).toSorted().join() !== [...columns].toSorted().join())
        throw new Error("archive_row_columns_mismatch");
      if ("tenant_id" in row && !tenantIds.has(stringValue(row.tenant_id))) throw new Error("archive_unknown_tenant");
      return JSON.parse(JSON.stringify(row));
    });
    records.set(meta.name, { rows, columns, sha256: meta.sha256 });
  }
  if (
    files.size !== records.size + 1 ||
    !records.has("tenants") ||
    records
      .get("tenants")!
      .rows.map((r) => stringValue(r.id))
      .toSorted()
      .join() !== [...tenantIds].toSorted().join()
  )
    throw new Error("archive_tenant_manifest_mismatch");
  if (url.startsWith("file:") && tenantIds.size > 1) throw new Error("single_tenant_archive_required");
  if (tenantIds.size !== raw.tenantIds.length) throw new Error("archive_duplicate_tenant");
  if (
    !Array.isArray(raw.auditHeads) ||
    JSON.stringify(raw.auditHeads) !==
      JSON.stringify(
        (records.get("audit_heads")?.rows ?? []).map((r) => ({
          tenantId: stringValue(r.tenant_id),
          seq: Number(r.seq),
          hash: stringValue(r.hash),
        })),
      )
  )
    throw new Error("archive_audit_head_mismatch");
  const encrypted = (records.get("employee_personnel")?.rows ?? []).filter((r) =>
    ["birth_date", "address", "statutory_details"].some((col) => r[col] !== null),
  );
  if (encrypted.length) {
    const cipher = await personnelCipherFromConfig(options.personnelKey);
    if (!cipher) throw new Error("archive_personnel_key_required");
    for (const row of encrypted) {
      const tenant = TenantId.of(stringValue(row.tenant_id)),
        employee = EmployeeId.of(stringValue(row.employee_id));
      for (const col of ["birth_date", "address", "statutory_details"])
        if (row[col] !== null) {
          if (typeof row[col] !== "string") throw new Error("archive_invalid_personnel_cipher");
          await cipher.decrypt(row[col], `${tenant.value}:${employee.value}:${col}`);
        }
    }
  }
  const db = await connect(url, true);
  let active = false;
  try {
    await db.begin(true);
    active = true;
    const tables = await db.tables();
    if (
      tables
        .map((t) => t.name)
        .toSorted()
        .join() !== [...records.keys()].toSorted().join()
    )
      throw new Error("archive_schema_tables_mismatch");
    for (const table of tables) {
      const data = records.get(table.name)!;
      if (
        table.columns
          .map((c) => c.name)
          .toSorted()
          .join() !== data.columns.toSorted().join()
      )
        throw new Error("archive_schema_columns_mismatch");
      const n = await db.read(`SELECT count(*) AS n FROM ${quote(table.name)}`);
      if (Number(n[0]?.n) !== 0) throw new Error("archive_target_must_be_empty");
    }
    for (const table of tableOrder(tables)) {
      const data = records.get(table.name)!;
      for (const row of rowOrder(table, data.rows)) {
        const values = table.columns.map((c) => valueFor(row, c, db.kind));
        await db.run(
          `INSERT INTO ${quote(table.name)} (${table.columns.map((c) => quote(c.name)).join(",")})${db.kind === "postgres" && table.name === "audit_events" ? " OVERRIDING SYSTEM VALUE" : ""} VALUES (${values.map(() => "?").join(",")})`,
          values,
        );
      }
    }
    for (const table of tables)
      if (hash(serialize(await rowsFor(db, table))) !== records.get(table.name)!.sha256)
        throw new Error("archive_restored_data_mismatch");
    await verifyData(db);
    if (db.kind === "sqlite") {
      if ((await db.read("PRAGMA foreign_key_check")).length) throw new Error("archive_foreign_key_invalid");
    } else
      await db.read(
        "SELECT setval(pg_get_serial_sequence('audit_events','id'),COALESCE((SELECT max(id) FROM audit_events),1),(SELECT count(*)>0 FROM audit_events))",
      );
    await db.commit();
    active = false;
  } finally {
    if (active) await db.rollback();
    await db.close();
  }
}
