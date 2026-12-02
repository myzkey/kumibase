CREATE TABLE "data_revisions" (
	"tenant_id" text PRIMARY KEY NOT NULL,
	"version" bigint DEFAULT 1 NOT NULL,
	CONSTRAINT "data_revisions_version" CHECK ("data_revisions"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "agreement36_findings" DROP CONSTRAINT "agreement36_findings_code";--> statement-breakpoint
ALTER TABLE "attendance_assignments" DROP CONSTRAINT "attendance_assignments_proportional";--> statement-breakpoint
ALTER TABLE "employee_personnel" DROP CONSTRAINT "employee_personnel_anonymized";--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "version" bigint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "suspended_at" bigint;--> statement-breakpoint
ALTER TABLE "attendance_assignments" ADD COLUMN "annual_workdays" integer;--> statement-breakpoint
ALTER TABLE "attendance_assignments" ADD COLUMN "weekly_contract_seconds" bigint;--> statement-breakpoint
ALTER TABLE "employee_personnel" ADD COLUMN "statutory_details" text;--> statement-breakpoint
ALTER TABLE "work_system_versions" ADD COLUMN "fixed_weekdays" text;--> statement-breakpoint
ALTER TABLE "work_system_versions" ADD COLUMN "flex_standard_day_seconds" integer;--> statement-breakpoint
ALTER TABLE "data_revisions" ADD CONSTRAINT "data_revisions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreement36_findings" ADD CONSTRAINT "agreement36_findings_code" CHECK ((code IN ('agreement_general_exceeds_law', 'agreement_special_exceeds_law', 'monthly_over_agreement', 'annual_over_agreement', 'months_over_general_exceeded', 'monthly_with_holiday_over_agreement', 'law_monthly_100h', 'law_multi_month_average_80h', 'law_annual_720h', 'approaching_monthly', 'approaching_annual', 'projected_monthly_over', 'history_incomplete')) IS TRUE);--> statement-breakpoint
ALTER TABLE "attendance_assignments" ADD CONSTRAINT "attendance_assignments_annual_days" CHECK ((annual_workdays IS NULL OR (annual_workdays BETWEEN 1 AND 366 AND annual_workdays = CAST(annual_workdays AS BIGINT))) IS TRUE);--> statement-breakpoint
ALTER TABLE "attendance_assignments" ADD CONSTRAINT "attendance_assignments_weekly_seconds" CHECK ((weekly_contract_seconds IS NULL OR (weekly_contract_seconds BETWEEN 0 AND 604800 AND weekly_contract_seconds = CAST(weekly_contract_seconds AS BIGINT))) IS TRUE);--> statement-breakpoint
ALTER TABLE "attendance_assignments" ADD CONSTRAINT "attendance_assignments_proportional" CHECK ((leave_grant_class = 'full' OR (weekly_workdays IS NOT NULL AND weekly_workdays = CAST(substr(leave_grant_class,5,1) AS INTEGER)) OR (weekly_workdays IS NULL AND annual_workdays IS NOT NULL)) IS TRUE);--> statement-breakpoint
ALTER TABLE "employee_personnel" ADD CONSTRAINT "employee_personnel_statutory_details" CHECK ((statutory_details IS NULL OR (char_length(statutory_details) BETWEEN 45 AND 40000 AND substr(statutory_details,1,3) = 'v1.' AND substr(statutory_details,4) ~ '^[A-Za-z0-9_-]+$')) IS TRUE);--> statement-breakpoint
ALTER TABLE "employee_personnel" ADD CONSTRAINT "employee_personnel_anonymized" CHECK ((anonymized_at IS NULL OR (anonymized_at BETWEEN 0 AND 253402300799 AND anonymized_at = CAST(anonymized_at AS BIGINT) AND anonymized_at <= updated_at AND birth_date IS NULL AND gender IS NULL AND address IS NULL AND retire_reason IS NULL AND statutory_details IS NULL)) IS TRUE);--> statement-breakpoint
ALTER TABLE "work_system_versions" ADD CONSTRAINT "work_system_versions_fixed_weekdays" CHECK ((fixed_weekdays IS NULL OR (kind = 'fixed' AND jsonb_typeof(fixed_weekdays::jsonb) = 'array' AND jsonb_array_length(fixed_weekdays::jsonb) = 7)) IS TRUE);--> statement-breakpoint
ALTER TABLE "work_system_versions" ADD CONSTRAINT "work_system_versions_flex_standard_day" CHECK ((flex_standard_day_seconds IS NULL OR (kind = 'flex' AND flex_standard_day_seconds BETWEEN 1 AND 86400 AND flex_standard_day_seconds = CAST(flex_standard_day_seconds AS BIGINT))) IS TRUE);
--> statement-breakpoint
ALTER TABLE data_revisions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE data_revisions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON data_revisions USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
--> statement-breakpoint
DO $$ DECLARE t record; BEGIN FOR t IN SELECT id FROM tenants LOOP PERFORM set_config('app.tenant_id',t.id,true); INSERT INTO data_revisions(tenant_id,version) VALUES(t.id,1); END LOOP; PERFORM set_config('app.tenant_id','',true); END $$;
