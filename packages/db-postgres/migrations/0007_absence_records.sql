CREATE TABLE "absence_records" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"employee_id" text NOT NULL,
	"start_date" text NOT NULL,
	"end_date" text NOT NULL,
	"unit" text NOT NULL,
	"seconds_per_day" bigint,
	"policy" text NOT NULL,
	"reviewed_by" text NOT NULL,
	"reviewed_at" bigint NOT NULL,
	"cancelled_at" bigint,
	CONSTRAINT "absence_records_period" CHECK (start_date <= end_date),
	CONSTRAINT "absence_records_unit" CHECK ((unit = 'day' AND seconds_per_day IS NULL) OR (unit = 'hours' AND seconds_per_day BETWEEN 3600 AND 86400 AND seconds_per_day % 3600 = 0)),
	CONSTRAINT "absence_records_times" CHECK (reviewed_at BETWEEN 0 AND 253402300799 AND (cancelled_at IS NULL OR cancelled_at >= reviewed_at))
);
--> statement-breakpoint
ALTER TABLE "absence_records" ADD CONSTRAINT "absence_records_tenant_id_employee_id_employees_tenant_id_id_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "public"."employees"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE absence_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE absence_records FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON absence_records USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
CREATE FUNCTION absence_records_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'absence_records_append_only' USING ERRCODE='23514'; END IF; IF OLD.cancelled_at IS NOT NULL OR NEW.cancelled_at IS NULL OR (to_jsonb(NEW) - 'cancelled_at') IS DISTINCT FROM (to_jsonb(OLD) - 'cancelled_at') THEN RAISE EXCEPTION 'absence_records_immutable' USING ERRCODE='23514'; END IF; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER absence_records_guard BEFORE UPDATE OR DELETE ON absence_records FOR EACH ROW EXECUTE FUNCTION absence_records_guard();
