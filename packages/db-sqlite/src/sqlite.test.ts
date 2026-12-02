import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createSqlUnitOfWorkFactory } from "@kumibase/db-sql";
import { defineSchemaConstraintContract } from "@kumibase/db-sql/testing";
import { defineRepositoryContract } from "@kumibase/platform-application/testing";
import { Miniflare } from "miniflare";

import { type D1DatabaseLike, d1Executor } from "./d1.ts";
import { openSqlite, readMigrationStatements } from "./node.ts";

/** テスト用の特権操作: トリガーを外して監査イベントを書き換える */
const TAMPER = "UPDATE audit_events SET data = '{\"tampered\":true}' WHERE tenant_id = ? AND seq = ?";

defineRepositoryContract("SQLite(better-sqlite3)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kumibase-sqlite-"));
  const sqlite = openSqlite(join(dir, "kumibase.db"));
  sqlite.migrate();
  return {
    uow: createSqlUnitOfWorkFactory(sqlite.executor),
    multiTenant: false,
    seedTenant: async () => {
      throw new Error("SQLite は1社1インスタンス");
    },
    async tamperAuditRecord(tenantId, seq) {
      sqlite.client.exec("DROP TRIGGER audit_events_seal_only");
      sqlite.client.prepare(TAMPER).run(tenantId, seq);
    },
    async close() {
      sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
});

defineRepositoryContract("Cloudflare D1(miniflare)", async () => {
  const mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('') } }",
    d1Databases: ["DB"],
  });
  const binding = await mf.getD1Database("DB");
  for (const statement of readMigrationStatements()) await binding.prepare(statement).run();
  const d1: D1DatabaseLike = {
    prepare: (sql) => wrap(binding.prepare(sql)),
    batch: (statements) => binding.batch(statements.map(unwrap)),
  };
  return {
    uow: createSqlUnitOfWorkFactory(d1Executor(d1)),
    multiTenant: false,
    seedTenant: async () => {
      throw new Error("D1 は1社1インスタンス");
    },
    async tamperAuditRecord(tenantId, seq) {
      await binding.prepare("DROP TRIGGER audit_events_seal_only").run();
      await binding.prepare(TAMPER).bind(tenantId, seq).run();
    },
    close: () => mf.dispose(),
  };
});

/* miniflare の D1 の型と、アダプタが受け取る最小の型をつなぐ */
type MfStatement = ReturnType<Awaited<ReturnType<Miniflare["getD1Database"]>>["prepare"]>;
const inner = new WeakMap<object, MfStatement>();
function wrap(s: MfStatement): ReturnType<D1DatabaseLike["prepare"]> {
  const w = {
    bind: (...values: (string | number | null)[]) => wrap(s.bind(...values)),
    all: async () => ({ results: (await s.all()).results }),
  };
  inner.set(w, s);
  return w;
}
function unwrap(w: object): MfStatement {
  const s = inner.get(w);
  if (!s) throw new Error("not a wrapped statement");
  return s;
}

defineSchemaConstraintContract("SQLite(better-sqlite3)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "kumibase-sqlite-constraints-"));
  const sqlite = openSqlite(join(dir, "kumibase.db"));
  sqlite.migrate();
  return {
    async run(sql, params) {
      sqlite.client.prepare(sql).run(...params);
    },
    async close() {
      sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
});

defineSchemaConstraintContract("Cloudflare D1(miniflare)", async () => {
  const mf = new Miniflare({
    modules: true,
    script: "export default { fetch() { return new Response('') } }",
    d1Databases: ["DB"],
  });
  const binding = await mf.getD1Database("DB");
  for (const statement of readMigrationStatements()) await binding.prepare(statement).run();
  return {
    async run(sql, params) {
      await binding
        .prepare(sql)
        .bind(...params)
        .run();
    },
    close: () => mf.dispose(),
  };
});
