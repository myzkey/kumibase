CREATE TABLE "agreement_conditions" (
	"tenant_id" text NOT NULL,
	"agreement_id" text NOT NULL,
	"version" bigint NOT NULL,
	"conditions" text NOT NULL,
	"reference" text NOT NULL,
	"reason" text NOT NULL,
	"recorded_at" bigint NOT NULL,
	"recorded_by" text NOT NULL,
	CONSTRAINT "agreement_conditions_tenant_id_agreement_id_version_pk" PRIMARY KEY("tenant_id","agreement_id","version"),
	CONSTRAINT "agreement_conditions_version" CHECK (version BETWEEN 1 AND 9007199254740991 AND version=CAST(version AS BIGINT)),
	CONSTRAINT "agreement_conditions_time" CHECK (recorded_at BETWEEN 0 AND 253402300799 AND recorded_at=CAST(recorded_at AS BIGINT)),
	CONSTRAINT "agreement_conditions_actor" CHECK ((recorded_by ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "agreement_conditions_reference" CHECK (char_length(trim(reference)) BETWEEN 1 AND 1000 AND char_length(reference) <= 1000),
	CONSTRAINT "agreement_conditions_reason" CHECK (char_length(trim(reason)) BETWEEN 1 AND 1000 AND char_length(reason) <= 1000),
	CONSTRAINT "agreement_conditions_json" CHECK ((octet_length(conditions) <= 1048576 AND jsonb_typeof(conditions::jsonb)='object' AND jsonb_typeof(conditions::jsonb->'employeeIds') IN ('array','null')) IS TRUE)
);
--> statement-breakpoint
ALTER TABLE "agreement_conditions" ADD CONSTRAINT "agreement_conditions_tenant_id_agreement_id_agreements36_tenant_id_id_fk" FOREIGN KEY ("tenant_id","agreement_id") REFERENCES "public"."agreements36"("tenant_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE agreement_conditions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE agreement_conditions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON agreement_conditions USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')) WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),''));
--> statement-breakpoint
CREATE FUNCTION agreement_conditions_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'agreement_conditions_append_only' USING ERRCODE='23514'; END IF;
    IF NEW.version <> (SELECT COALESCE(MAX(version),0)+1 FROM agreement_conditions WHERE tenant_id=NEW.tenant_id AND agreement_id=NEW.agreement_id) THEN RAISE EXCEPTION 'agreement_conditions_stale_version' USING ERRCODE='23514'; END IF;
    IF NEW.recorded_at < COALESCE((SELECT MAX(recorded_at) FROM agreement_conditions WHERE tenant_id=NEW.tenant_id AND agreement_id=NEW.agreement_id),0) OR NEW.recorded_at < (SELECT created_at FROM agreements36 WHERE tenant_id=NEW.tenant_id AND id=NEW.agreement_id) THEN RAISE EXCEPTION 'agreement_conditions_time_reversed' USING ERRCODE='23514'; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(NEW.conditions::jsonb->'employeeIds')='array' THEN NEW.conditions::jsonb->'employeeIds' ELSE '[]'::jsonb END) AS person(id) WHERE NOT EXISTS(SELECT 1 FROM employees WHERE tenant_id=NEW.tenant_id AND id=person.id)) THEN RAISE EXCEPTION 'agreement_conditions_employee_scope' USING ERRCODE='23514'; END IF;
    RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER agreement_conditions_guard BEFORE INSERT OR UPDATE OR DELETE ON agreement_conditions FOR EACH ROW EXECUTE FUNCTION agreement_conditions_guard();
--> statement-breakpoint
UPDATE schema_version SET version=13 WHERE id=1;
