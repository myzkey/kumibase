CREATE TABLE work_protections (
 tenant_id TEXT NOT NULL, employee_id TEXT NOT NULL, version INTEGER NOT NULL, conditions TEXT NOT NULL,
 maternity_absence_id TEXT, recorded_by TEXT NOT NULL, recorded_at INTEGER NOT NULL,
 PRIMARY KEY (tenant_id,employee_id,version),
 FOREIGN KEY (tenant_id,employee_id) REFERENCES employees(tenant_id,id),
 FOREIGN KEY (tenant_id,recorded_by) REFERENCES memberships(tenant_id,user_id),
 FOREIGN KEY (maternity_absence_id) REFERENCES absence_records(id),
 CHECK(version BETWEEN 1 AND 9007199254740991), CHECK(recorded_at BETWEEN 0 AND 253402300799),
 CHECK(length(conditions)<=1000000 AND json_valid(conditions) AND json_type(conditions)='object')
);
--> statement-breakpoint
CREATE TRIGGER work_protections_no_update BEFORE UPDATE ON work_protections BEGIN SELECT RAISE(ABORT,'immutable work protection'); END;
--> statement-breakpoint
CREATE TRIGGER work_protections_no_delete BEFORE DELETE ON work_protections BEGIN SELECT RAISE(ABORT,'immutable work protection'); END;
--> statement-breakpoint
UPDATE schema_version SET version=17 WHERE id=1;
