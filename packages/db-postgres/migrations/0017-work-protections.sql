CREATE TABLE work_protections (
 tenant_id TEXT NOT NULL, employee_id TEXT NOT NULL, version BIGINT NOT NULL, conditions TEXT NOT NULL,
 maternity_absence_id TEXT, recorded_by TEXT NOT NULL, recorded_at BIGINT NOT NULL,
 PRIMARY KEY (tenant_id,employee_id,version),
 FOREIGN KEY (tenant_id,employee_id) REFERENCES employees(tenant_id,id),
 FOREIGN KEY (tenant_id,recorded_by) REFERENCES memberships(tenant_id,user_id),
 FOREIGN KEY (maternity_absence_id) REFERENCES absence_records(id),
 CHECK(version BETWEEN 1 AND 9007199254740991), CHECK(recorded_at BETWEEN 0 AND 253402300799),
 CHECK(length(conditions)<=1000000 AND jsonb_typeof(conditions::jsonb)='object')
);
--> statement-breakpoint
ALTER TABLE work_protections ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE work_protections FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON work_protections USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')) WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),''));
--> statement-breakpoint
CREATE TRIGGER work_protections_immutable BEFORE UPDATE OR DELETE ON work_protections FOR EACH ROW EXECUTE FUNCTION kumibase_flex_conditions_immutable();
--> statement-breakpoint
UPDATE schema_version SET version=17 WHERE id=1;
