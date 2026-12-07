CREATE TABLE flex_period_conditions (
 tenant_id TEXT NOT NULL, employee_id TEXT NOT NULL, workplace_id TEXT NOT NULL, month TEXT NOT NULL,
 version BIGINT NOT NULL, conditions TEXT NOT NULL, reviewed_by TEXT NOT NULL, reviewed_at BIGINT NOT NULL,
 PRIMARY KEY (tenant_id, employee_id, workplace_id, month, version),
 FOREIGN KEY (tenant_id, employee_id) REFERENCES employees(tenant_id,id),
 FOREIGN KEY (tenant_id, workplace_id) REFERENCES workplaces(tenant_id,id),
 FOREIGN KEY (tenant_id, reviewed_by) REFERENCES memberships(tenant_id,user_id),
 CHECK (version BETWEEN 1 AND 9007199254740991), CHECK (reviewed_at BETWEEN 0 AND 253402300799),
 CHECK (length(month)=7 AND substr(month,5,1)='-' AND substr(month,6,2) BETWEEN '01' AND '12'),
 CHECK (length(conditions)<=16384 AND jsonb_typeof(conditions::jsonb) IN ('object','null'))
);
--> statement-breakpoint
ALTER TABLE flex_period_conditions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE flex_period_conditions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON flex_period_conditions USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')) WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),''));
--> statement-breakpoint
CREATE FUNCTION kumibase_flex_conditions_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'immutable flex period conditions' USING ERRCODE='23514'; END $$;
--> statement-breakpoint
CREATE TRIGGER flex_period_conditions_immutable BEFORE UPDATE OR DELETE ON flex_period_conditions FOR EACH ROW EXECUTE FUNCTION kumibase_flex_conditions_immutable();
--> statement-breakpoint
UPDATE schema_version SET version=16 WHERE id=1;
