/**
 * PoC のスキーマ。本実装では Drizzle のスキーマ(方言ごと)とマイグレーションに置き換える。
 */

/** SQLite と D1 で共通 */
export const SQLITE_DDL = [
  "CREATE TABLE tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL)",
  "CREATE TABLE employees (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), name TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1)",
  "CREATE TABLE audit_heads (tenant_id TEXT PRIMARY KEY REFERENCES tenants(id), seq INTEGER NOT NULL, hash TEXT NOT NULL)",
  "CREATE TABLE audit_logs (tenant_id TEXT NOT NULL REFERENCES tenants(id), seq INTEGER NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL, action TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (tenant_id, seq))",
  // batch の中で前提条件が崩れたときに、制約違反で batch 全体を失敗させるための表(行は残さない)
  "CREATE TABLE tx_guard (ok INTEGER NOT NULL CHECK (ok = 1))",
  "CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END",
  "CREATE TRIGGER audit_logs_no_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END",
  // 方式B: 追記してから封印する。書き込みは連番の INSERT だけで、チェーンは封印処理が付ける
  "CREATE TABLE audit_events (id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id TEXT NOT NULL REFERENCES tenants(id), action TEXT NOT NULL, payload TEXT NOT NULL, seq INTEGER, prev_hash TEXT, hash TEXT, UNIQUE (tenant_id, seq))",
  // 許す更新は「未封印の行に、封印の列を一度だけ埋める」ことだけ
  `CREATE TRIGGER audit_events_seal_only BEFORE UPDATE ON audit_events
     WHEN OLD.hash IS NOT NULL OR NEW.hash IS NULL OR NEW.id IS NOT OLD.id OR NEW.tenant_id IS NOT OLD.tenant_id OR NEW.action IS NOT OLD.action OR NEW.payload IS NOT OLD.payload
     BEGIN SELECT RAISE(ABORT, 'audit_events is append-only'); END`,
  "CREATE TRIGGER audit_events_no_delete BEFORE DELETE ON audit_events BEGIN SELECT RAISE(ABORT, 'audit_events is append-only'); END",
];

/** PostgreSQL。所有者ロール(マイグレーション用)で実行する */
export const PG_DDL = [
  "CREATE TABLE tenants (id TEXT PRIMARY KEY, name TEXT NOT NULL)",
  "CREATE TABLE employees (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), name TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1)",
  "CREATE TABLE audit_heads (tenant_id TEXT PRIMARY KEY REFERENCES tenants(id), seq INTEGER NOT NULL, hash TEXT NOT NULL)",
  "CREATE TABLE audit_logs (tenant_id TEXT NOT NULL REFERENCES tenants(id), seq INTEGER NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL, action TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (tenant_id, seq))",
  `CREATE FUNCTION reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit_logs is append-only'; END $$`,
  "CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation()",
  "CREATE TABLE audit_events (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id), action TEXT NOT NULL, payload TEXT NOT NULL, seq INTEGER, prev_hash TEXT, hash TEXT, UNIQUE (tenant_id, seq))",
  `CREATE FUNCTION audit_events_seal_only() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
     IF TG_OP = 'DELETE' OR OLD.hash IS NOT NULL OR NEW.hash IS NULL OR NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.action <> OLD.action OR NEW.payload <> OLD.payload THEN
       RAISE EXCEPTION 'audit_events is append-only';
     END IF;
     RETURN NEW;
   END $$`,
  "CREATE TRIGGER audit_events_seal_only BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION audit_events_seal_only()",
  // RLS: 追加の防御層。テナントの文脈が無ければ 0 行(fail-closed)
  ...["tenants", "employees", "audit_heads", "audit_logs", "audit_events"].flatMap((t) => {
    const col = t === "tenants" ? "id" : "tenant_id";
    const cond = `${col} = NULLIF(current_setting('app.tenant_id', true), '')`;
    return [
      `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`,
      `ALTER TABLE ${t} FORCE ROW LEVEL SECURITY`,
      `CREATE POLICY tenant_isolation ON ${t} USING (${cond}) WITH CHECK (${cond})`,
    ];
  }),
  // アプリのロールには必要な権限だけを与える。監査ログは追記と参照のみ
  "GRANT SELECT ON tenants TO kumibase_app",
  "GRANT SELECT, INSERT, UPDATE ON employees, audit_heads TO kumibase_app",
  "GRANT SELECT, INSERT ON audit_logs TO kumibase_app",
  // 方式B: 封印の列だけを更新できる(列単位の権限)
  "GRANT SELECT, INSERT ON audit_events TO kumibase_app",
  "GRANT UPDATE (seq, prev_hash, hash) ON audit_events TO kumibase_app",
];
