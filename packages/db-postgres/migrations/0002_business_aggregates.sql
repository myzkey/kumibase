CREATE TABLE "agreement36_findings" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"agreement_id" text NOT NULL,
	"employee_id" text NOT NULL,
	"period_start" text NOT NULL,
	"code" text NOT NULL,
	"severity" text NOT NULL,
	"detected_at" bigint NOT NULL,
	"notified_at" bigint,
	CONSTRAINT "agreement36_findings_id" CHECK ((id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "agreement36_findings_period_start" CHECK ((period_start ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND CAST(substr(period_start,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(period_start,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(period_start,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(period_start,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(period_start,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(period_start,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(period_start,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(period_start,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "agreement36_findings_code" CHECK ((code IN ('agreement_general_exceeds_law', 'agreement_special_exceeds_law', 'monthly_over_agreement', 'annual_over_agreement', 'months_over_general_exceeded', 'monthly_with_holiday_over_agreement', 'law_monthly_100h', 'law_multi_month_average_80h', 'law_annual_720h', 'approaching_monthly', 'approaching_annual', 'projected_monthly_over')) IS TRUE),
	CONSTRAINT "agreement36_findings_severity" CHECK ((severity IN ('violation', 'warning')) IS TRUE),
	CONSTRAINT "agreement36_findings_detected_at" CHECK ((detected_at BETWEEN 0 AND 253402300799 AND detected_at = CAST(detected_at AS BIGINT)) IS TRUE),
	CONSTRAINT "agreement36_findings_notified_at" CHECK ((notified_at IS NULL OR (notified_at BETWEEN 0 AND 253402300799 AND notified_at = CAST(notified_at AS BIGINT) AND notified_at >= detected_at)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "agreements36" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"workplace_id" text NOT NULL,
	"period_start" text NOT NULL,
	"general_monthly" integer NOT NULL,
	"general_annual" integer NOT NULL,
	"special_monthly" integer,
	"special_annual" integer,
	"special_max_months" integer,
	"yearly_variable" integer NOT NULL,
	"filed_on" text,
	"version" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "agreements36_id" CHECK ((id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "agreements36_period_start" CHECK ((period_start ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND CAST(substr(period_start,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(period_start,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(period_start,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(period_start,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(period_start,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(period_start,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(period_start,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(period_start,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "agreements36_general" CHECK ((general_monthly BETWEEN 1 AND 2678400 AND general_monthly = CAST(general_monthly AS BIGINT) AND general_annual BETWEEN 1 AND 31622400 AND general_annual = CAST(general_annual AS BIGINT) AND general_monthly <= general_annual) IS TRUE),
	CONSTRAINT "agreements36_special" CHECK (((special_monthly IS NULL AND special_annual IS NULL AND special_max_months IS NULL) OR (special_monthly IS NOT NULL AND special_annual IS NOT NULL AND special_max_months IS NOT NULL AND special_monthly BETWEEN 1 AND 2678400 AND special_monthly = CAST(special_monthly AS BIGINT) AND special_monthly > general_monthly AND special_annual BETWEEN 1 AND 31622400 AND special_annual = CAST(special_annual AS BIGINT) AND special_annual >= general_annual AND special_max_months BETWEEN 1 AND 12 AND special_max_months = CAST(special_max_months AS BIGINT))) IS TRUE),
	CONSTRAINT "agreements36_yearly_variable" CHECK ((yearly_variable IN (0,1)) IS TRUE),
	CONSTRAINT "agreements36_filed_on" CHECK ((filed_on IS NULL OR (filed_on ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND CAST(substr(filed_on,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(filed_on,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(filed_on,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(filed_on,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(filed_on,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(filed_on,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(filed_on,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(filed_on,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END AND filed_on < (CAST(CAST(substr(period_start,1,4) AS INTEGER) + 1 AS TEXT) || '-' || CASE WHEN substr(period_start,6) = '02-29' THEN '02-28' ELSE substr(period_start,6) END))) IS TRUE),
	CONSTRAINT "agreements36_version" CHECK ((version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE),
	CONSTRAINT "agreements36_timestamps" CHECK ((created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT) AND updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT) AND updated_at >= created_at) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "attendance_assignment_histories" (
	"tenant_id" text NOT NULL,
	"employee_id" text NOT NULL,
	"version" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "attendance_assignment_histories_tenant_id_employee_id" PRIMARY KEY("tenant_id","employee_id"),
	CONSTRAINT "attendance_assignment_histories_version" CHECK ((version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE),
	CONSTRAINT "attendance_assignment_histories_updated_at" CHECK ((updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "attendance_assignments" (
	"tenant_id" text NOT NULL,
	"employee_id" text NOT NULL,
	"effective_from" text NOT NULL,
	"work_system_id" text NOT NULL,
	"leave_grant_class" text NOT NULL,
	"leave_grant_method" text NOT NULL,
	"grant_month_day" text,
	"weekly_workdays" integer,
	CONSTRAINT "attendance_assignments_tenant_id_employee_id_effective_from" PRIMARY KEY("tenant_id","employee_id","effective_from"),
	CONSTRAINT "attendance_assignments_effective_from" CHECK ((effective_from ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND CAST(substr(effective_from,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(effective_from,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(effective_from,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(effective_from,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(effective_from,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(effective_from,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(effective_from,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(effective_from,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "attendance_assignments_class" CHECK ((leave_grant_class IN ('full', 'days1', 'days2', 'days3', 'days4')) IS TRUE),
	CONSTRAINT "attendance_assignments_weekly_workdays" CHECK ((weekly_workdays IS NULL OR (weekly_workdays BETWEEN 1 AND 7 AND weekly_workdays = CAST(weekly_workdays AS BIGINT))) IS TRUE),
	CONSTRAINT "attendance_assignments_proportional" CHECK ((leave_grant_class = 'full' OR (weekly_workdays IS NOT NULL AND weekly_workdays = CAST(substr(leave_grant_class,5,1) AS INTEGER))) IS TRUE),
	CONSTRAINT "attendance_assignments_method" CHECK (((leave_grant_method = 'hire_date' AND grant_month_day IS NULL) OR (leave_grant_method = 'fixed_date' AND grant_month_day IS NOT NULL AND char_length(grant_month_day) = 5 AND '2001-' || grant_month_day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND CAST(substr('2001-' || grant_month_day,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr('2001-' || grant_month_day,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr('2001-' || grant_month_day,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr('2001-' || grant_month_day,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr('2001-' || grant_month_day,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr('2001-' || grant_month_day,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr('2001-' || grant_month_day,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "calendar_overrides" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"workplace_id" text NOT NULL,
	"date" text NOT NULL,
	"kind" text NOT NULL,
	"created_at" bigint NOT NULL,
	CONSTRAINT "calendar_overrides_id" CHECK ((id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "calendar_overrides_date" CHECK ((date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND CAST(substr(date,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(date,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(date,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(date,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(date,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(date,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(date,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(date,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "calendar_overrides_kind" CHECK ((kind IN ('holiday', 'workday', 'legal_holiday')) IS TRUE),
	CONSTRAINT "calendar_overrides_created_at" CHECK ((created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "closing_events" (
	"tenant_id" text NOT NULL,
	"closing_period_id" text NOT NULL,
	"seq" integer NOT NULL,
	"event" text NOT NULL,
	"actor" text NOT NULL,
	"reason" text,
	"occurred_at" bigint NOT NULL,
	CONSTRAINT "closing_events_tenant_id_closing_period_id_seq" PRIMARY KEY("tenant_id","closing_period_id","seq"),
	CONSTRAINT "closing_events_seq" CHECK ((seq BETWEEN 1 AND 200 AND seq = CAST(seq AS BIGINT)) IS TRUE),
	CONSTRAINT "closing_events_event" CHECK (((event = 'close' AND seq % 2 = 1 AND reason IS NULL) OR (event = 'reopen' AND seq % 2 = 0 AND reason IS NOT NULL)) IS TRUE),
	CONSTRAINT "closing_events_actor" CHECK ((actor ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "closing_events_reason" CHECK ((reason IS NULL OR (char_length(reason) BETWEEN 1 AND 500)) IS TRUE),
	CONSTRAINT "closing_events_occurred_at" CHECK ((occurred_at BETWEEN 0 AND 253402300799 AND occurred_at = CAST(occurred_at AS BIGINT)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "closing_periods" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"workplace_id" text NOT NULL,
	"period" text NOT NULL,
	"version" bigint NOT NULL,
	CONSTRAINT "closing_periods_id" CHECK ((id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "closing_periods_period" CHECK ((period ~ '^[0-9]{4}-[0-9]{2}$' AND CAST(substr(period,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(period,6,2) AS INTEGER) BETWEEN 1 AND 12) IS TRUE),
	CONSTRAINT "closing_periods_version" CHECK ((version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "closing_results" (
	"tenant_id" text NOT NULL,
	"closing_period_id" text NOT NULL,
	"closing_seq" integer NOT NULL,
	"employee_id" text NOT NULL,
	"totals" text NOT NULL,
	"engine_version" text NOT NULL,
	CONSTRAINT "closing_results_tenant_id_closing_period_id_closing_seq_employee_id" PRIMARY KEY("tenant_id","closing_period_id","closing_seq","employee_id"),
	CONSTRAINT "closing_results_closing_seq" CHECK ((closing_seq BETWEEN 1 AND 200 AND closing_seq = CAST(closing_seq AS BIGINT) AND closing_seq % 2 = 1) IS TRUE),
	CONSTRAINT "closing_results_totals" CHECK ((jsonb_typeof(totals::jsonb) = 'object' AND jsonb_typeof(totals::jsonb->'workedSeconds') = 'number' AND (totals::jsonb->>'workedSeconds')::numeric BETWEEN 0 AND 31622400 AND trunc((totals::jsonb->>'workedSeconds')::numeric) = (totals::jsonb->>'workedSeconds')::numeric AND jsonb_typeof(totals::jsonb->'statutorySeconds') = 'number' AND (totals::jsonb->>'statutorySeconds')::numeric BETWEEN 0 AND 31622400 AND trunc((totals::jsonb->>'statutorySeconds')::numeric) = (totals::jsonb->>'statutorySeconds')::numeric AND jsonb_typeof(totals::jsonb->'withinScheduledSeconds') = 'number' AND (totals::jsonb->>'withinScheduledSeconds')::numeric BETWEEN 0 AND 31622400 AND trunc((totals::jsonb->>'withinScheduledSeconds')::numeric) = (totals::jsonb->>'withinScheduledSeconds')::numeric AND jsonb_typeof(totals::jsonb->'extraWithinStatutorySeconds') = 'number' AND (totals::jsonb->>'extraWithinStatutorySeconds')::numeric BETWEEN 0 AND 31622400 AND trunc((totals::jsonb->>'extraWithinStatutorySeconds')::numeric) = (totals::jsonb->>'extraWithinStatutorySeconds')::numeric AND jsonb_typeof(totals::jsonb->'overtimeSeconds') = 'number' AND (totals::jsonb->>'overtimeSeconds')::numeric BETWEEN 0 AND 31622400 AND trunc((totals::jsonb->>'overtimeSeconds')::numeric) = (totals::jsonb->>'overtimeSeconds')::numeric AND jsonb_typeof(totals::jsonb->'overtimeOver60hSeconds') = 'number' AND (totals::jsonb->>'overtimeOver60hSeconds')::numeric BETWEEN 0 AND 31622400 AND trunc((totals::jsonb->>'overtimeOver60hSeconds')::numeric) = (totals::jsonb->>'overtimeOver60hSeconds')::numeric AND jsonb_typeof(totals::jsonb->'lateNightSeconds') = 'number' AND (totals::jsonb->>'lateNightSeconds')::numeric BETWEEN 0 AND 31622400 AND trunc((totals::jsonb->>'lateNightSeconds')::numeric) = (totals::jsonb->>'lateNightSeconds')::numeric AND jsonb_typeof(totals::jsonb->'legalHolidaySeconds') = 'number' AND (totals::jsonb->>'legalHolidaySeconds')::numeric BETWEEN 0 AND 31622400 AND trunc((totals::jsonb->>'legalHolidaySeconds')::numeric) = (totals::jsonb->>'legalHolidaySeconds')::numeric AND jsonb_typeof(totals::jsonb->'paidLeaveSeconds') = 'number' AND (totals::jsonb->>'paidLeaveSeconds')::numeric BETWEEN 0 AND 31622400 AND trunc((totals::jsonb->>'paidLeaveSeconds')::numeric) = (totals::jsonb->>'paidLeaveSeconds')::numeric AND (totals::jsonb->>'overtimeOver60hSeconds')::numeric <= (totals::jsonb->>'overtimeSeconds')::numeric AND (totals::jsonb->>'legalHolidaySeconds')::numeric <= (totals::jsonb->>'workedSeconds')::numeric) IS TRUE),
	CONSTRAINT "closing_results_engine_version" CHECK ((char_length(engine_version) BETWEEN 1 AND 32 AND engine_version ~ '^[0-9A-Za-z.+-]+$') IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "departments" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"parent_id" text,
	"name" text NOT NULL,
	"closed_at" bigint,
	"version" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "departments_id" CHECK ((id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "departments_name" CHECK ((char_length(name) BETWEEN 1 AND 100) IS TRUE),
	CONSTRAINT "departments_parent" CHECK ((parent_id IS NULL OR parent_id <> id) IS TRUE),
	CONSTRAINT "departments_closed_at" CHECK ((closed_at IS NULL OR (closed_at BETWEEN 0 AND 253402300799 AND closed_at = CAST(closed_at AS BIGINT) AND closed_at >= created_at AND closed_at <= updated_at)) IS TRUE),
	CONSTRAINT "departments_version" CHECK ((version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE),
	CONSTRAINT "departments_timestamps" CHECK ((created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT) AND updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT) AND updated_at >= created_at) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "employee_personnel" (
	"tenant_id" text NOT NULL,
	"employee_id" text NOT NULL,
	"birth_date" text,
	"gender" text,
	"address" text,
	"retire_reason" text,
	"anonymized_at" bigint,
	"version" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "employee_personnel_tenant_id_employee_id" PRIMARY KEY("tenant_id","employee_id"),
	CONSTRAINT "employee_personnel_birth_date" CHECK ((birth_date IS NULL OR (char_length(birth_date) BETWEEN 45 AND 100 AND substr(birth_date,1,3) = 'v1.' AND substr(birth_date,4) ~ '^[A-Za-z0-9_-]+$')) IS TRUE),
	CONSTRAINT "employee_personnel_address" CHECK ((address IS NULL OR (char_length(address) BETWEEN 45 AND 1700 AND substr(address,1,3) = 'v1.' AND substr(address,4) ~ '^[A-Za-z0-9_-]+$')) IS TRUE),
	CONSTRAINT "employee_personnel_gender" CHECK ((gender IS NULL OR (gender IN ('female', 'male', 'unspecified'))) IS TRUE),
	CONSTRAINT "employee_personnel_retire_reason" CHECK ((retire_reason IS NULL OR (char_length(retire_reason) BETWEEN 1 AND 200)) IS TRUE),
	CONSTRAINT "employee_personnel_anonymized" CHECK ((anonymized_at IS NULL OR (anonymized_at BETWEEN 0 AND 253402300799 AND anonymized_at = CAST(anonymized_at AS BIGINT) AND anonymized_at <= updated_at AND birth_date IS NULL AND gender IS NULL AND address IS NULL AND retire_reason IS NULL)) IS TRUE),
	CONSTRAINT "employee_personnel_version" CHECK ((version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE),
	CONSTRAINT "employee_personnel_updated_at" CHECK ((updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "employment_histories" (
	"tenant_id" text NOT NULL,
	"employee_id" text NOT NULL,
	"version" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "employment_histories_tenant_id_employee_id" PRIMARY KEY("tenant_id","employee_id"),
	CONSTRAINT "employment_histories_version" CHECK ((version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE),
	CONSTRAINT "employment_histories_updated_at" CHECK ((updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "employment_terms" (
	"tenant_id" text NOT NULL,
	"employee_id" text NOT NULL,
	"effective_from" text NOT NULL,
	"workplace_id" text NOT NULL,
	"department_id" text,
	"job_title" text,
	"employment_type" text NOT NULL,
	CONSTRAINT "employment_terms_tenant_id_employee_id_effective_from" PRIMARY KEY("tenant_id","employee_id","effective_from"),
	CONSTRAINT "employment_terms_effective_from" CHECK ((effective_from ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND CAST(substr(effective_from,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(effective_from,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(effective_from,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(effective_from,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(effective_from,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(effective_from,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(effective_from,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(effective_from,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "employment_terms_job_title" CHECK ((job_title IS NULL OR (char_length(job_title) BETWEEN 1 AND 100)) IS TRUE),
	CONSTRAINT "employment_terms_employment_type" CHECK ((employment_type IN ('regular', 'fixed_term', 'part_time', 'other')) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "holiday_calendar_histories" (
	"tenant_id" text NOT NULL,
	"workplace_id" text NOT NULL,
	"version" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "holiday_calendar_histories_tenant_id_workplace_id" PRIMARY KEY("tenant_id","workplace_id"),
	CONSTRAINT "holiday_calendar_histories_version" CHECK ((version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE),
	CONSTRAINT "holiday_calendar_histories_updated_at" CHECK ((updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "holiday_calendars" (
	"tenant_id" text NOT NULL,
	"workplace_id" text NOT NULL,
	"effective_from" text NOT NULL,
	"weekdays" integer NOT NULL,
	"include_national_holidays" integer NOT NULL,
	CONSTRAINT "holiday_calendars_tenant_id_workplace_id_effective_from" PRIMARY KEY("tenant_id","workplace_id","effective_from"),
	CONSTRAINT "holiday_calendars_effective_from" CHECK ((effective_from ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND CAST(substr(effective_from,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(effective_from,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(effective_from,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(effective_from,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(effective_from,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(effective_from,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(effective_from,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(effective_from,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "holiday_calendars_weekdays" CHECK ((weekdays BETWEEN 0 AND 126 AND weekdays = CAST(weekdays AS BIGINT)) IS TRUE),
	CONSTRAINT "holiday_calendars_include_national_holidays" CHECK ((include_national_holidays IN (0,1)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "leave_grants" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"employee_id" text NOT NULL,
	"date" text NOT NULL,
	"days" double precision NOT NULL,
	"expires_on" text NOT NULL,
	"source" text NOT NULL,
	"attended" integer,
	"workdays" integer,
	"created_at" bigint NOT NULL,
	CONSTRAINT "leave_grants_id" CHECK ((id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "leave_grants_date" CHECK ((date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND CAST(substr(date,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(date,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(date,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(date,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(date,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(date,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(date,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(date,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "leave_grants_expires_on" CHECK ((expires_on ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND CAST(substr(expires_on,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(expires_on,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(expires_on,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(expires_on,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(expires_on,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(expires_on,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(expires_on,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(expires_on,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END AND expires_on > date) IS TRUE),
	CONSTRAINT "leave_grants_days" CHECK ((days BETWEEN 0.5 AND 40 AND days * 2 = CAST(days * 2 AS INTEGER)) IS TRUE),
	CONSTRAINT "leave_grants_source" CHECK ((source IN ('statutory', 'manual', 'proposal')) IS TRUE),
	CONSTRAINT "leave_grants_attendance" CHECK (((attended IS NULL AND workdays IS NULL) OR (attended IS NOT NULL AND workdays IS NOT NULL AND workdays BETWEEN 0 AND 400 AND workdays = CAST(workdays AS BIGINT) AND attended BETWEEN 0 AND 400 AND attended = CAST(attended AS BIGINT) AND attended <= workdays)) IS TRUE),
	CONSTRAINT "leave_grants_created_at" CHECK ((created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "leave_usages" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"employee_id" text NOT NULL,
	"date" text NOT NULL,
	"unit" text NOT NULL,
	"hours" integer,
	"origin" text NOT NULL,
	"request_id" text,
	"cancelled_at" bigint,
	"created_at" bigint NOT NULL,
	CONSTRAINT "leave_usages_id" CHECK ((id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "leave_usages_date" CHECK ((date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND CAST(substr(date,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(date,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(date,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(date,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(date,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(date,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(date,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(date,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "leave_usages_hours" CHECK (((unit IN ('day','half') AND hours IS NULL) OR (unit = 'hours' AND hours IS NOT NULL AND hours BETWEEN 1 AND 23 AND hours = CAST(hours AS BIGINT))) IS TRUE),
	CONSTRAINT "leave_usages_origin" CHECK (((origin = 'request' AND request_id IS NOT NULL) OR (origin IN ('planned','designated') AND request_id IS NULL)) IS TRUE),
	CONSTRAINT "leave_usages_cancelled_at" CHECK ((cancelled_at IS NULL OR (cancelled_at BETWEEN 0 AND 253402300799 AND cancelled_at = CAST(cancelled_at AS BIGINT) AND cancelled_at >= created_at)) IS TRUE),
	CONSTRAINT "leave_usages_created_at" CHECK ((created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "punch_events" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"employee_id" text NOT NULL,
	"kind" text NOT NULL,
	"occurred_at" bigint NOT NULL,
	"recorded_at" bigint NOT NULL,
	"source" text NOT NULL,
	"supersedes_id" text,
	"voided" integer NOT NULL,
	"request_id" text,
	"ip" text,
	"user_agent" text,
	"lat" double precision,
	"lng" double precision,
	CONSTRAINT "punch_events_id" CHECK ((id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "punch_events_kind" CHECK ((kind IN ('clock_in', 'clock_out', 'break_start', 'break_end')) IS TRUE),
	CONSTRAINT "punch_events_source" CHECK ((source IN ('web', 'mobile', 'api', 'correction')) IS TRUE),
	CONSTRAINT "punch_events_occurred_at" CHECK ((occurred_at BETWEEN 0 AND 253402300799 AND occurred_at = CAST(occurred_at AS BIGINT)) IS TRUE),
	CONSTRAINT "punch_events_recorded_at" CHECK ((recorded_at BETWEEN 0 AND 253402300799 AND recorded_at = CAST(recorded_at AS BIGINT)) IS TRUE),
	CONSTRAINT "punch_events_future" CHECK ((occurred_at <= recorded_at + 300) IS TRUE),
	CONSTRAINT "punch_events_voided" CHECK ((voided IN (0,1)) IS TRUE),
	CONSTRAINT "punch_events_correction" CHECK (((source = 'correction' AND request_id IS NOT NULL) OR (source <> 'correction' AND request_id IS NULL AND supersedes_id IS NULL AND voided = 0)) IS TRUE),
	CONSTRAINT "punch_events_void_target" CHECK ((voided = 0 OR supersedes_id IS NOT NULL) IS TRUE),
	CONSTRAINT "punch_events_supersedes" CHECK ((supersedes_id IS NULL OR (supersedes_id <> id)) IS TRUE),
	CONSTRAINT "punch_events_ip" CHECK ((ip IS NULL OR (char_length(ip) BETWEEN 2 AND 45 AND ip ~ '^[0-9a-f:.]+$')) IS TRUE),
	CONSTRAINT "punch_events_user_agent" CHECK ((user_agent IS NULL OR (char_length(user_agent) BETWEEN 1 AND 512)) IS TRUE),
	CONSTRAINT "punch_events_location" CHECK (((lat IS NULL AND lng IS NULL) OR (lat IS NOT NULL AND lng IS NOT NULL AND lat BETWEEN -90 AND 90 AND lng BETWEEN -180 AND 180)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "request_corrections" (
	"tenant_id" text NOT NULL,
	"request_id" text NOT NULL,
	"seq" integer NOT NULL,
	"target_id" text,
	"kind" text NOT NULL,
	"at" bigint,
	CONSTRAINT "request_corrections_tenant_id_request_id_seq" PRIMARY KEY("tenant_id","request_id","seq"),
	CONSTRAINT "request_corrections_seq" CHECK ((seq BETWEEN 1 AND 20 AND seq = CAST(seq AS BIGINT)) IS TRUE),
	CONSTRAINT "request_corrections_target" CHECK ((target_id IS NULL OR (target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) IS TRUE),
	CONSTRAINT "request_corrections_kind" CHECK ((kind IN ('clock_in', 'clock_out', 'break_start', 'break_end')) IS TRUE),
	CONSTRAINT "request_corrections_at" CHECK ((at IS NULL OR (at BETWEEN 0 AND 253402300799 AND at = CAST(at AS BIGINT))) IS TRUE),
	CONSTRAINT "request_corrections_item" CHECK ((target_id IS NOT NULL OR at IS NOT NULL) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "request_decisions" (
	"tenant_id" text NOT NULL,
	"request_id" text NOT NULL,
	"step" integer NOT NULL,
	"decided_by" text NOT NULL,
	"decision" text NOT NULL,
	"comment" text,
	"decided_at" bigint NOT NULL,
	CONSTRAINT "request_decisions_tenant_id_request_id_step" PRIMARY KEY("tenant_id","request_id","step"),
	CONSTRAINT "request_decisions_step" CHECK ((step BETWEEN 1 AND 5 AND step = CAST(step AS BIGINT)) IS TRUE),
	CONSTRAINT "request_decisions_decided_by" CHECK ((decided_by ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "request_decisions_decision" CHECK ((decision IN ('approve', 'reject')) IS TRUE),
	CONSTRAINT "request_decisions_comment" CHECK ((comment IS NULL OR (char_length(comment) BETWEEN 1 AND 500)) IS TRUE),
	CONSTRAINT "request_decisions_decided_at" CHECK ((decided_at BETWEEN 0 AND 253402300799 AND decided_at = CAST(decided_at AS BIGINT)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "requests" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"employee_id" text NOT NULL,
	"requested_by" text NOT NULL,
	"type" text NOT NULL,
	"date" text NOT NULL,
	"leave_unit" text,
	"leave_hours" integer,
	"reason" text,
	"status" text NOT NULL,
	"required_steps" integer NOT NULL,
	"version" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "requests_id" CHECK ((id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "requests_requested_by" CHECK ((requested_by ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "requests_date" CHECK ((date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND CAST(substr(date,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(date,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(date,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(date,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(date,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(date,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(date,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(date,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "requests_type" CHECK ((type IN ('punch_correction', 'leave', 'break_waiver')) IS TRUE),
	CONSTRAINT "requests_reason" CHECK ((reason IS NULL OR (char_length(reason) BETWEEN 1 AND 500)) IS TRUE),
	CONSTRAINT "requests_status" CHECK ((status IN ('pending', 'approved', 'rejected', 'withdrawn')) IS TRUE),
	CONSTRAINT "requests_required_steps" CHECK ((required_steps BETWEEN 1 AND 5 AND required_steps = CAST(required_steps AS BIGINT)) IS TRUE),
	CONSTRAINT "requests_payload" CHECK (((type <> 'leave' AND leave_unit IS NULL AND leave_hours IS NULL) OR (type = 'leave' AND leave_unit IS NOT NULL AND ((leave_unit IN ('day','half') AND leave_hours IS NULL) OR (leave_unit = 'hours' AND leave_hours IS NOT NULL AND leave_hours BETWEEN 1 AND 23 AND leave_hours = CAST(leave_hours AS BIGINT))))) IS TRUE),
	CONSTRAINT "requests_version" CHECK ((version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE),
	CONSTRAINT "requests_timestamps" CHECK ((created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT) AND updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT) AND updated_at >= created_at) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "shift_assignments" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"employee_id" text NOT NULL,
	"date" text NOT NULL,
	"start" integer,
	"end" integer,
	"break_seconds" integer,
	"superseded_by" text,
	"created_at" bigint NOT NULL,
	CONSTRAINT "shift_assignments_id" CHECK ((id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "shift_assignments_date" CHECK ((date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND CAST(substr(date,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(date,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(date,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(date,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(date,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(date,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(date,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(date,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "shift_assignments_schedule" CHECK (((start IS NULL AND "end" IS NULL AND break_seconds IS NULL) OR (start IS NOT NULL AND "end" IS NOT NULL AND break_seconds IS NOT NULL AND start BETWEEN 0 AND 86399 AND start = CAST(start AS BIGINT) AND "end" BETWEEN 1 AND 172799 AND "end" = CAST("end" AS BIGINT) AND "end" > start AND "end" <= start + 86400 AND break_seconds BETWEEN 0 AND 86399 AND break_seconds = CAST(break_seconds AS BIGINT) AND break_seconds < "end" - start)) IS TRUE),
	CONSTRAINT "shift_assignments_superseded_by" CHECK ((superseded_by IS NULL OR (superseded_by ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND superseded_by <> id)) IS TRUE),
	CONSTRAINT "shift_assignments_created_at" CHECK ((created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "work_rule_histories" (
	"tenant_id" text NOT NULL,
	"workplace_id" text NOT NULL,
	"version" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "work_rule_histories_tenant_id_workplace_id" PRIMARY KEY("tenant_id","workplace_id"),
	CONSTRAINT "work_rule_histories_version" CHECK ((version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE),
	CONSTRAINT "work_rule_histories_updated_at" CHECK ((updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT)) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "work_rules" (
	"tenant_id" text NOT NULL,
	"workplace_id" text NOT NULL,
	"effective_from" text NOT NULL,
	"week_start" integer NOT NULL,
	"closing_day" integer NOT NULL,
	"auto_deduct_break" integer NOT NULL,
	"legal_holiday_kind" text NOT NULL,
	"legal_holiday_day" integer,
	CONSTRAINT "work_rules_tenant_id_workplace_id_effective_from" PRIMARY KEY("tenant_id","workplace_id","effective_from"),
	CONSTRAINT "work_rules_effective_from" CHECK ((effective_from ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND CAST(substr(effective_from,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(effective_from,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(effective_from,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(effective_from,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(effective_from,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(effective_from,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(effective_from,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(effective_from,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "work_rules_week_start" CHECK ((week_start BETWEEN 0 AND 6 AND week_start = CAST(week_start AS BIGINT)) IS TRUE),
	CONSTRAINT "work_rules_closing_day" CHECK ((closing_day BETWEEN 0 AND 28 AND closing_day = CAST(closing_day AS BIGINT)) IS TRUE),
	CONSTRAINT "work_rules_auto_deduct_break" CHECK ((auto_deduct_break IN (0,1)) IS TRUE),
	CONSTRAINT "work_rules_legal_holiday" CHECK (((legal_holiday_kind = 'calendar' AND legal_holiday_day IS NULL) OR (legal_holiday_kind = 'weekday' AND legal_holiday_day IS NOT NULL AND legal_holiday_day BETWEEN 0 AND 6 AND legal_holiday_day = CAST(legal_holiday_day AS BIGINT))) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "work_system_versions" (
	"tenant_id" text NOT NULL,
	"work_system_id" text NOT NULL,
	"effective_from" text NOT NULL,
	"kind" text NOT NULL,
	"start" integer,
	"end" integer,
	"break_seconds" integer,
	"settlement_months" integer,
	"frame_basis" text,
	"contract_seconds" integer,
	CONSTRAINT "work_system_versions_tenant_id_work_system_id_effective_from" PRIMARY KEY("tenant_id","work_system_id","effective_from"),
	CONSTRAINT "work_system_versions_effective_from" CHECK ((effective_from ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND CAST(substr(effective_from,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(effective_from,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(effective_from,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(effective_from,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(effective_from,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(effective_from,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(effective_from,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(effective_from,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "work_system_versions_definition" CHECK (((kind = 'fixed' AND start IS NOT NULL AND "end" IS NOT NULL AND break_seconds IS NOT NULL AND start BETWEEN 0 AND 86399 AND start = CAST(start AS BIGINT) AND "end" BETWEEN 1 AND 172799 AND "end" = CAST("end" AS BIGINT) AND "end" > start AND "end" <= start + 86400 AND break_seconds BETWEEN 0 AND 86399 AND break_seconds = CAST(break_seconds AS BIGINT) AND break_seconds < "end" - start AND settlement_months IS NULL AND frame_basis IS NULL AND contract_seconds IS NULL) OR (kind = 'monthly_variable' AND start IS NULL AND "end" IS NULL AND break_seconds IS NULL AND settlement_months IS NULL AND frame_basis IS NULL AND contract_seconds IS NULL) OR (kind = 'flex' AND start IS NULL AND "end" IS NULL AND break_seconds IS NULL AND settlement_months IS NOT NULL AND settlement_months BETWEEN 1 AND 3 AND settlement_months = CAST(settlement_months AS BIGINT) AND frame_basis IS NOT NULL AND frame_basis IN ('statutory', 'scheduled_days') AND (contract_seconds IS NULL OR (contract_seconds BETWEEN 1 AND 31622400 AND contract_seconds = CAST(contract_seconds AS BIGINT))))) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "work_systems" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"name" text NOT NULL,
	"version" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "work_systems_id" CHECK ((id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "work_systems_name" CHECK ((char_length(name) BETWEEN 1 AND 100) IS TRUE),
	CONSTRAINT "work_systems_version" CHECK ((version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE),
	CONSTRAINT "work_systems_timestamps" CHECK ((created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT) AND updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT) AND updated_at >= created_at) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "workplaces" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"name" text NOT NULL,
	"special_measure" integer NOT NULL,
	"timezone" text NOT NULL,
	"version" bigint NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "workplaces_id" CHECK ((id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') IS TRUE),
	CONSTRAINT "workplaces_name" CHECK ((char_length(name) BETWEEN 1 AND 100) IS TRUE),
	CONSTRAINT "workplaces_special_measure" CHECK ((special_measure IN (0,1)) IS TRUE),
	CONSTRAINT "workplaces_timezone" CHECK ((char_length(timezone) BETWEEN 1 AND 64 AND timezone ~ '^[A-Za-z][A-Za-z0-9_+/-]*$') IS TRUE),
	CONSTRAINT "workplaces_version" CHECK ((version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE),
	CONSTRAINT "workplaces_timestamps" CHECK ((created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT) AND updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT) AND updated_at >= created_at) IS TRUE)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "agreement36_findings_dedupe" ON "agreement36_findings" USING btree ("tenant_id","agreement_id","employee_id","period_start","code");--> statement-breakpoint
CREATE UNIQUE INDEX "agreements36_tenant_id_id" ON "agreements36" USING btree ("tenant_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "agreements36_tenant_id_workplace_id_period_start" ON "agreements36" USING btree ("tenant_id","workplace_id","period_start");--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_overrides_tenant_id_workplace_id_date" ON "calendar_overrides" USING btree ("tenant_id","workplace_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "closing_periods_tenant_id_id" ON "closing_periods" USING btree ("tenant_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "closing_periods_tenant_id_workplace_id_period" ON "closing_periods" USING btree ("tenant_id","workplace_id","period");--> statement-breakpoint
CREATE UNIQUE INDEX "departments_tenant_id_id" ON "departments" USING btree ("tenant_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "leave_grants_tenant_id_employee_id_date" ON "leave_grants" USING btree ("tenant_id","employee_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "leave_usages_tenant_id_id" ON "leave_usages" USING btree ("tenant_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "leave_usages_request" ON "leave_usages" USING btree ("tenant_id","request_id") WHERE request_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "punch_events_tenant_id_id" ON "punch_events" USING btree ("tenant_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "punch_events_tenant_id_employee_id_id" ON "punch_events" USING btree ("tenant_id","employee_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "punch_events_tenant_id_supersedes_id" ON "punch_events" USING btree ("tenant_id","supersedes_id");--> statement-breakpoint
CREATE UNIQUE INDEX "request_corrections_tenant_id_request_id_target_id" ON "request_corrections" USING btree ("tenant_id","request_id","target_id");--> statement-breakpoint
CREATE UNIQUE INDEX "request_decisions_tenant_id_request_id_decided_by" ON "request_decisions" USING btree ("tenant_id","request_id","decided_by");--> statement-breakpoint
CREATE UNIQUE INDEX "requests_tenant_id_id" ON "requests" USING btree ("tenant_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "requests_tenant_id_employee_id_id" ON "requests" USING btree ("tenant_id","employee_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "shift_assignments_tenant_id_id" ON "shift_assignments" USING btree ("tenant_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "shift_assignments_link_key" ON "shift_assignments" USING btree ("tenant_id","employee_id","date","id");--> statement-breakpoint
CREATE UNIQUE INDEX "shift_assignments_current" ON "shift_assignments" USING btree ("tenant_id","employee_id","date") WHERE superseded_by IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "work_systems_tenant_id_id" ON "work_systems" USING btree ("tenant_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "workplaces_tenant_id_id" ON "workplaces" USING btree ("tenant_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "employees_tenant_id" ON "employees" USING btree ("tenant_id","id");--> statement-breakpoint
ALTER TABLE "agreement36_findings" ADD CONSTRAINT "agreement36_findings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreement36_findings" ADD CONSTRAINT "agreement36_findings_tenant_id_agreement_id_agreements36_tenant_id_id_fk" FOREIGN KEY ("tenant_id","agreement_id") REFERENCES "public"."agreements36"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreement36_findings" ADD CONSTRAINT "agreement36_findings_tenant_id_employee_id_employees_tenant_id_id_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "public"."employees"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreements36" ADD CONSTRAINT "agreements36_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreements36" ADD CONSTRAINT "agreements36_tenant_id_workplace_id_workplaces_tenant_id_id_fk" FOREIGN KEY ("tenant_id","workplace_id") REFERENCES "public"."workplaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_assignment_histories" ADD CONSTRAINT "attendance_assignment_histories_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_assignment_histories" ADD CONSTRAINT "attendance_assignment_histories_tenant_id_employee_id_employees_tenant_id_id_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "public"."employees"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_assignments" ADD CONSTRAINT "attendance_assignments_tenant_id_employee_id_attendance_assignment_histories_tenant_id_employee_id_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "public"."attendance_assignment_histories"("tenant_id","employee_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_assignments" ADD CONSTRAINT "attendance_assignments_tenant_id_work_system_id_work_systems_tenant_id_id_fk" FOREIGN KEY ("tenant_id","work_system_id") REFERENCES "public"."work_systems"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_overrides" ADD CONSTRAINT "calendar_overrides_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_overrides" ADD CONSTRAINT "calendar_overrides_tenant_id_workplace_id_workplaces_tenant_id_id_fk" FOREIGN KEY ("tenant_id","workplace_id") REFERENCES "public"."workplaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closing_events" ADD CONSTRAINT "closing_events_tenant_id_closing_period_id_closing_periods_tenant_id_id_fk" FOREIGN KEY ("tenant_id","closing_period_id") REFERENCES "public"."closing_periods"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closing_periods" ADD CONSTRAINT "closing_periods_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closing_periods" ADD CONSTRAINT "closing_periods_tenant_id_workplace_id_workplaces_tenant_id_id_fk" FOREIGN KEY ("tenant_id","workplace_id") REFERENCES "public"."workplaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closing_results" ADD CONSTRAINT "closing_results_tenant_id_closing_period_id_closing_seq_closing_events_tenant_id_closing_period_id_seq_fk" FOREIGN KEY ("tenant_id","closing_period_id","closing_seq") REFERENCES "public"."closing_events"("tenant_id","closing_period_id","seq") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closing_results" ADD CONSTRAINT "closing_results_tenant_id_employee_id_employees_tenant_id_id_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "public"."employees"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "departments" ADD CONSTRAINT "departments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "departments" ADD CONSTRAINT "departments_tenant_id_parent_id_departments_tenant_id_id_fk" FOREIGN KEY ("tenant_id","parent_id") REFERENCES "public"."departments"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_personnel" ADD CONSTRAINT "employee_personnel_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_personnel" ADD CONSTRAINT "employee_personnel_tenant_id_employee_id_employees_tenant_id_id_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "public"."employees"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employment_histories" ADD CONSTRAINT "employment_histories_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employment_histories" ADD CONSTRAINT "employment_histories_tenant_id_employee_id_employees_tenant_id_id_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "public"."employees"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employment_terms" ADD CONSTRAINT "employment_terms_tenant_id_employee_id_employment_histories_tenant_id_employee_id_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "public"."employment_histories"("tenant_id","employee_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employment_terms" ADD CONSTRAINT "employment_terms_tenant_id_workplace_id_workplaces_tenant_id_id_fk" FOREIGN KEY ("tenant_id","workplace_id") REFERENCES "public"."workplaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employment_terms" ADD CONSTRAINT "employment_terms_tenant_id_department_id_departments_tenant_id_id_fk" FOREIGN KEY ("tenant_id","department_id") REFERENCES "public"."departments"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holiday_calendar_histories" ADD CONSTRAINT "holiday_calendar_histories_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holiday_calendar_histories" ADD CONSTRAINT "holiday_calendar_histories_tenant_id_workplace_id_workplaces_tenant_id_id_fk" FOREIGN KEY ("tenant_id","workplace_id") REFERENCES "public"."workplaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holiday_calendars" ADD CONSTRAINT "holiday_calendars_tenant_id_workplace_id_holiday_calendar_histories_tenant_id_workplace_id_fk" FOREIGN KEY ("tenant_id","workplace_id") REFERENCES "public"."holiday_calendar_histories"("tenant_id","workplace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_grants" ADD CONSTRAINT "leave_grants_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_grants" ADD CONSTRAINT "leave_grants_tenant_id_employee_id_employees_tenant_id_id_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "public"."employees"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_usages" ADD CONSTRAINT "leave_usages_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_usages" ADD CONSTRAINT "leave_usages_tenant_id_employee_id_employees_tenant_id_id_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "public"."employees"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_usages" ADD CONSTRAINT "leave_usages_tenant_id_employee_id_request_id_requests_tenant_id_employee_id_id_fk" FOREIGN KEY ("tenant_id","employee_id","request_id") REFERENCES "public"."requests"("tenant_id","employee_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "punch_events" ADD CONSTRAINT "punch_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "punch_events" ADD CONSTRAINT "punch_events_tenant_id_employee_id_employees_tenant_id_id_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "public"."employees"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "punch_events" ADD CONSTRAINT "punch_events_tenant_id_employee_id_supersedes_id_punch_events_tenant_id_employee_id_id_fk" FOREIGN KEY ("tenant_id","employee_id","supersedes_id") REFERENCES "public"."punch_events"("tenant_id","employee_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "punch_events" ADD CONSTRAINT "punch_events_tenant_id_employee_id_request_id_requests_tenant_id_employee_id_id_fk" FOREIGN KEY ("tenant_id","employee_id","request_id") REFERENCES "public"."requests"("tenant_id","employee_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_corrections" ADD CONSTRAINT "request_corrections_tenant_id_request_id_requests_tenant_id_id_fk" FOREIGN KEY ("tenant_id","request_id") REFERENCES "public"."requests"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_decisions" ADD CONSTRAINT "request_decisions_tenant_id_request_id_requests_tenant_id_id_fk" FOREIGN KEY ("tenant_id","request_id") REFERENCES "public"."requests"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requests" ADD CONSTRAINT "requests_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requests" ADD CONSTRAINT "requests_tenant_id_employee_id_employees_tenant_id_id_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "public"."employees"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_assignments" ADD CONSTRAINT "shift_assignments_replacement" FOREIGN KEY ("tenant_id","employee_id","date","superseded_by") REFERENCES "public"."shift_assignments"("tenant_id","employee_id","date","id") ON DELETE no action ON UPDATE no action DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "shift_assignments" ADD CONSTRAINT "shift_assignments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shift_assignments" ADD CONSTRAINT "shift_assignments_tenant_id_employee_id_employees_tenant_id_id_fk" FOREIGN KEY ("tenant_id","employee_id") REFERENCES "public"."employees"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_rule_histories" ADD CONSTRAINT "work_rule_histories_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_rule_histories" ADD CONSTRAINT "work_rule_histories_tenant_id_workplace_id_workplaces_tenant_id_id_fk" FOREIGN KEY ("tenant_id","workplace_id") REFERENCES "public"."workplaces"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_rules" ADD CONSTRAINT "work_rules_tenant_id_workplace_id_work_rule_histories_tenant_id_workplace_id_fk" FOREIGN KEY ("tenant_id","workplace_id") REFERENCES "public"."work_rule_histories"("tenant_id","workplace_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_system_versions" ADD CONSTRAINT "work_system_versions_tenant_id_work_system_id_work_systems_tenant_id_id_fk" FOREIGN KEY ("tenant_id","work_system_id") REFERENCES "public"."work_systems"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_systems" ADD CONSTRAINT "work_systems_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workplaces" ADD CONSTRAINT "workplaces_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "punch_events_employee_time" ON "punch_events" USING btree ("tenant_id","employee_id","occurred_at");