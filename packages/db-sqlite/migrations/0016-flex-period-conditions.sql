CREATE TABLE flex_period_conditions (
 tenant_id TEXT NOT NULL, employee_id TEXT NOT NULL, workplace_id TEXT NOT NULL, month TEXT NOT NULL,
 version INTEGER NOT NULL, conditions TEXT NOT NULL, reviewed_by TEXT NOT NULL, reviewed_at INTEGER NOT NULL,
 PRIMARY KEY (tenant_id, employee_id, workplace_id, month, version),
 FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id,id),
 FOREIGN KEY (tenant_id, workplace_id) REFERENCES workplaces(tenant_id,id),
 FOREIGN KEY (tenant_id, reviewed_by) REFERENCES memberships(tenant_id,user_id),
 CHECK (version BETWEEN 1 AND 9007199254740991), CHECK (reviewed_at BETWEEN 0 AND 253402300799),
 CHECK (length(month)=7 AND substr(month,5,1)='-' AND substr(month,6,2) BETWEEN '01' AND '12'),
 CHECK (length(conditions)<=16384 AND json_valid(conditions) AND json_type(conditions) IN ('object','null'))
);
--> statement-breakpoint
CREATE TRIGGER flex_period_conditions_no_update BEFORE UPDATE ON flex_period_conditions BEGIN SELECT RAISE(ABORT,'immutable flex period conditions'); END;
--> statement-breakpoint
CREATE TRIGGER flex_period_conditions_no_delete BEFORE DELETE ON flex_period_conditions BEGIN SELECT RAISE(ABORT,'immutable flex period conditions'); END;
--> statement-breakpoint
UPDATE schema_version SET version=16 WHERE id=1;
