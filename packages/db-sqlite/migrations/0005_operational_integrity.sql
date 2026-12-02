-- 再構築中の参照切れを避け、同じ移行内で全業務トリガーを再作成する。
DROP TRIGGER IF EXISTS employment_terms_no_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS employment_terms_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS attendance_assignments_no_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS attendance_assignments_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS work_system_versions_no_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS work_system_versions_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS work_rules_no_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS work_rules_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS holiday_calendars_no_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS holiday_calendars_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS request_corrections_no_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS request_corrections_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS request_decisions_no_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS request_decisions_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS leave_grants_no_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS leave_grants_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS closing_events_no_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS closing_events_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS closing_results_no_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS closing_results_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS employment_terms_ordered;
--> statement-breakpoint
DROP TRIGGER IF EXISTS attendance_assignments_ordered;
--> statement-breakpoint
DROP TRIGGER IF EXISTS work_system_versions_ordered;
--> statement-breakpoint
DROP TRIGGER IF EXISTS work_rules_ordered;
--> statement-breakpoint
DROP TRIGGER IF EXISTS holiday_calendars_ordered;
--> statement-breakpoint
DROP TRIGGER IF EXISTS employment_terms_hire;
--> statement-breakpoint
DROP TRIGGER IF EXISTS work_rules_period_start;
--> statement-breakpoint
DROP TRIGGER IF EXISTS closing_events_ordered;
--> statement-breakpoint
DROP TRIGGER IF EXISTS request_decisions_valid;
--> statement-breakpoint
DROP TRIGGER IF EXISTS request_corrections_valid;
--> statement-breakpoint
DROP TRIGGER IF EXISTS punch_events_approved;
--> statement-breakpoint
DROP TRIGGER IF EXISTS punch_events_target;
--> statement-breakpoint
DROP TRIGGER IF EXISTS leave_usages_approved;
--> statement-breakpoint
DROP TRIGGER IF EXISTS personnel_anonymized;
--> statement-breakpoint
DROP TRIGGER IF EXISTS agreements36_filed;
--> statement-breakpoint
DROP TRIGGER IF EXISTS requests_immutable;
--> statement-breakpoint
DROP TRIGGER IF EXISTS shift_assignments_immutable;
--> statement-breakpoint
DROP TRIGGER IF EXISTS leave_usages_immutable;
--> statement-breakpoint
DROP TRIGGER IF EXISTS agreement36_findings_immutable;
--> statement-breakpoint
DROP TRIGGER IF EXISTS punch_events_immutable;
--> statement-breakpoint
DROP TRIGGER IF EXISTS punch_events_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS shift_assignments_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS leave_usages_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS agreement36_findings_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS agreements36_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS employee_personnel_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS employment_histories_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS attendance_assignment_histories_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS work_rule_histories_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS holiday_calendar_histories_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS work_systems_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS closing_periods_no_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS departments_tree_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS departments_tree_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS departments_closed;
--> statement-breakpoint
DROP TRIGGER IF EXISTS punch_events_payload;
--> statement-breakpoint
CREATE TABLE `data_revisions` (
	`tenant_id` text PRIMARY KEY NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "data_revisions_version" CHECK("data_revisions"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE `__new_agreement36_findings` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`agreement_id` text NOT NULL,
	`employee_id` text NOT NULL,
	`period_start` text NOT NULL,
	`code` text NOT NULL,
	`severity` text NOT NULL,
	`detected_at` integer NOT NULL,
	`notified_at` integer,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tenant_id`,`agreement_id`) REFERENCES `agreements36`(`tenant_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tenant_id`,`employee_id`) REFERENCES `employees`(`tenant_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "agreement36_findings_id" CHECK((length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE),
	CONSTRAINT "agreement36_findings_period_start" CHECK((period_start GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(period_start,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(period_start,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(period_start,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(period_start,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(period_start,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(period_start,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(period_start,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(period_start,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "agreement36_findings_code" CHECK((code IN ('agreement_general_exceeds_law', 'agreement_special_exceeds_law', 'monthly_over_agreement', 'annual_over_agreement', 'months_over_general_exceeded', 'monthly_with_holiday_over_agreement', 'law_monthly_100h', 'law_multi_month_average_80h', 'law_annual_720h', 'approaching_monthly', 'approaching_annual', 'projected_monthly_over', 'history_incomplete')) IS TRUE),
	CONSTRAINT "agreement36_findings_severity" CHECK((severity IN ('violation', 'warning')) IS TRUE),
	CONSTRAINT "agreement36_findings_detected_at" CHECK((detected_at BETWEEN 0 AND 253402300799 AND detected_at = CAST(detected_at AS BIGINT)) IS TRUE),
	CONSTRAINT "agreement36_findings_notified_at" CHECK((notified_at IS NULL OR (notified_at BETWEEN 0 AND 253402300799 AND notified_at = CAST(notified_at AS BIGINT) AND notified_at >= detected_at)) IS TRUE)
);
--> statement-breakpoint
INSERT INTO `__new_agreement36_findings`("id", "tenant_id", "agreement_id", "employee_id", "period_start", "code", "severity", "detected_at", "notified_at") SELECT "id", "tenant_id", "agreement_id", "employee_id", "period_start", "code", "severity", "detected_at", "notified_at" FROM `agreement36_findings`;--> statement-breakpoint
DROP TABLE `agreement36_findings`;--> statement-breakpoint
ALTER TABLE `__new_agreement36_findings` RENAME TO `agreement36_findings`;--> statement-breakpoint
CREATE UNIQUE INDEX `agreement36_findings_dedupe` ON `agreement36_findings` (`tenant_id`,`agreement_id`,`employee_id`,`period_start`,`code`);--> statement-breakpoint
CREATE TABLE `__new_attendance_assignments` (
	`tenant_id` text NOT NULL,
	`employee_id` text NOT NULL,
	`effective_from` text NOT NULL,
	`work_system_id` text NOT NULL,
	`leave_grant_class` text NOT NULL,
	`leave_grant_method` text NOT NULL,
	`grant_month_day` text,
	`weekly_workdays` integer,
	`annual_workdays` integer,
	`weekly_contract_seconds` integer,
	PRIMARY KEY(`tenant_id`, `employee_id`, `effective_from`),
	FOREIGN KEY (`tenant_id`,`employee_id`) REFERENCES `attendance_assignment_histories`(`tenant_id`,`employee_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tenant_id`,`work_system_id`) REFERENCES `work_systems`(`tenant_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "attendance_assignments_effective_from" CHECK((effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(effective_from,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(effective_from,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(effective_from,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(effective_from,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(effective_from,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(effective_from,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(effective_from,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(effective_from,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "attendance_assignments_class" CHECK((leave_grant_class IN ('full', 'days1', 'days2', 'days3', 'days4')) IS TRUE),
	CONSTRAINT "attendance_assignments_weekly_workdays" CHECK((weekly_workdays IS NULL OR (weekly_workdays BETWEEN 1 AND 7 AND weekly_workdays = CAST(weekly_workdays AS BIGINT))) IS TRUE),
	CONSTRAINT "attendance_assignments_proportional" CHECK((leave_grant_class = 'full' OR (weekly_workdays IS NOT NULL AND weekly_workdays = CAST(substr(leave_grant_class,5,1) AS INTEGER)) OR (weekly_workdays IS NULL AND annual_workdays IS NOT NULL)) IS TRUE),
	CONSTRAINT "attendance_assignments_annual_days" CHECK((annual_workdays IS NULL OR (annual_workdays BETWEEN 1 AND 366 AND annual_workdays = CAST(annual_workdays AS BIGINT))) IS TRUE),
	CONSTRAINT "attendance_assignments_weekly_seconds" CHECK((weekly_contract_seconds IS NULL OR (weekly_contract_seconds BETWEEN 0 AND 604800 AND weekly_contract_seconds = CAST(weekly_contract_seconds AS BIGINT))) IS TRUE),
	CONSTRAINT "attendance_assignments_method" CHECK(((leave_grant_method = 'hire_date' AND grant_month_day IS NULL) OR (leave_grant_method = 'fixed_date' AND grant_month_day IS NOT NULL AND length(grant_month_day) = 5 AND '2001-' || grant_month_day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr('2001-' || grant_month_day,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr('2001-' || grant_month_day,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr('2001-' || grant_month_day,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr('2001-' || grant_month_day,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr('2001-' || grant_month_day,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr('2001-' || grant_month_day,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr('2001-' || grant_month_day,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END)) IS TRUE)
);
--> statement-breakpoint
INSERT INTO `__new_attendance_assignments`("tenant_id", "employee_id", "effective_from", "work_system_id", "leave_grant_class", "leave_grant_method", "grant_month_day", "weekly_workdays", "annual_workdays", "weekly_contract_seconds") SELECT "tenant_id", "employee_id", "effective_from", "work_system_id", "leave_grant_class", "leave_grant_method", "grant_month_day", "weekly_workdays", NULL, NULL FROM `attendance_assignments`;--> statement-breakpoint
DROP TABLE `attendance_assignments`;--> statement-breakpoint
ALTER TABLE `__new_attendance_assignments` RENAME TO `attendance_assignments`;--> statement-breakpoint
CREATE TABLE `__new_employee_personnel` (
	`tenant_id` text NOT NULL,
	`employee_id` text NOT NULL,
	`birth_date` text,
	`gender` text,
	`address` text,
	`retire_reason` text,
	`statutory_details` text,
	`anonymized_at` integer,
	`version` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`tenant_id`, `employee_id`),
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tenant_id`,`employee_id`) REFERENCES `employees`(`tenant_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "employee_personnel_birth_date" CHECK((birth_date IS NULL OR (length(birth_date) BETWEEN 45 AND 100 AND substr(birth_date,1,3) = 'v1.' AND substr(birth_date,4) NOT GLOB '*[^A-Za-z0-9_-]*')) IS TRUE),
	CONSTRAINT "employee_personnel_address" CHECK((address IS NULL OR (length(address) BETWEEN 45 AND 1700 AND substr(address,1,3) = 'v1.' AND substr(address,4) NOT GLOB '*[^A-Za-z0-9_-]*')) IS TRUE),
	CONSTRAINT "employee_personnel_statutory_details" CHECK((statutory_details IS NULL OR (length(statutory_details) BETWEEN 45 AND 40000 AND substr(statutory_details,1,3) = 'v1.' AND substr(statutory_details,4) NOT GLOB '*[^A-Za-z0-9_-]*')) IS TRUE),
	CONSTRAINT "employee_personnel_gender" CHECK((gender IS NULL OR (gender IN ('female', 'male', 'unspecified'))) IS TRUE),
	CONSTRAINT "employee_personnel_retire_reason" CHECK((retire_reason IS NULL OR (length(retire_reason) BETWEEN 1 AND 200)) IS TRUE),
	CONSTRAINT "employee_personnel_anonymized" CHECK((anonymized_at IS NULL OR (anonymized_at BETWEEN 0 AND 253402300799 AND anonymized_at = CAST(anonymized_at AS BIGINT) AND anonymized_at <= updated_at AND birth_date IS NULL AND gender IS NULL AND address IS NULL AND retire_reason IS NULL AND statutory_details IS NULL)) IS TRUE),
	CONSTRAINT "employee_personnel_version" CHECK((version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE),
	CONSTRAINT "employee_personnel_updated_at" CHECK((updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT)) IS TRUE)
);
--> statement-breakpoint
INSERT INTO `__new_employee_personnel`("tenant_id", "employee_id", "birth_date", "gender", "address", "retire_reason", "statutory_details", "anonymized_at", "version", "updated_at") SELECT "tenant_id", "employee_id", "birth_date", "gender", "address", "retire_reason", NULL, "anonymized_at", "version", "updated_at" FROM `employee_personnel`;--> statement-breakpoint
DROP TABLE `employee_personnel`;--> statement-breakpoint
ALTER TABLE `__new_employee_personnel` RENAME TO `employee_personnel`;--> statement-breakpoint
ALTER TABLE `memberships` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `memberships` ADD `suspended_at` integer;--> statement-breakpoint
CREATE TABLE `__new_work_system_versions` (
	`tenant_id` text NOT NULL,
	`work_system_id` text NOT NULL,
	`effective_from` text NOT NULL,
	`kind` text NOT NULL,
	`start` integer,
	`end` integer,
	`break_seconds` integer,
	`settlement_months` integer,
	`frame_basis` text,
	`contract_seconds` integer,
	`fixed_weekdays` text,
	`flex_standard_day_seconds` integer,
	PRIMARY KEY(`tenant_id`, `work_system_id`, `effective_from`),
	FOREIGN KEY (`tenant_id`,`work_system_id`) REFERENCES `work_systems`(`tenant_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "work_system_versions_effective_from" CHECK((effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(effective_from,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(effective_from,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(effective_from,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(effective_from,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(effective_from,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(effective_from,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(effective_from,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(effective_from,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "work_system_versions_fixed_weekdays" CHECK((fixed_weekdays IS NULL OR (kind = 'fixed' AND json_valid(fixed_weekdays) AND json_type(fixed_weekdays) = 'array' AND json_array_length(fixed_weekdays) = 7)) IS TRUE),
	CONSTRAINT "work_system_versions_flex_standard_day" CHECK((flex_standard_day_seconds IS NULL OR (kind = 'flex' AND flex_standard_day_seconds BETWEEN 1 AND 86400 AND flex_standard_day_seconds = CAST(flex_standard_day_seconds AS BIGINT))) IS TRUE),
	CONSTRAINT "work_system_versions_definition" CHECK(((kind = 'fixed' AND start IS NOT NULL AND "end" IS NOT NULL AND break_seconds IS NOT NULL AND start BETWEEN 0 AND 86399 AND start = CAST(start AS BIGINT) AND "end" BETWEEN 1 AND 172799 AND "end" = CAST("end" AS BIGINT) AND "end" > start AND "end" <= start + 86400 AND break_seconds BETWEEN 0 AND 86399 AND break_seconds = CAST(break_seconds AS BIGINT) AND break_seconds < "end" - start AND settlement_months IS NULL AND frame_basis IS NULL AND contract_seconds IS NULL) OR (kind = 'monthly_variable' AND start IS NULL AND "end" IS NULL AND break_seconds IS NULL AND settlement_months IS NULL AND frame_basis IS NULL AND contract_seconds IS NULL) OR (kind = 'flex' AND start IS NULL AND "end" IS NULL AND break_seconds IS NULL AND settlement_months IS NOT NULL AND settlement_months BETWEEN 1 AND 3 AND settlement_months = CAST(settlement_months AS BIGINT) AND frame_basis IS NOT NULL AND frame_basis IN ('statutory', 'scheduled_days') AND (contract_seconds IS NULL OR (contract_seconds BETWEEN 1 AND 31622400 AND contract_seconds = CAST(contract_seconds AS BIGINT))))) IS TRUE)
);
--> statement-breakpoint
INSERT INTO `__new_work_system_versions`("tenant_id", "work_system_id", "effective_from", "kind", "start", "end", "break_seconds", "settlement_months", "frame_basis", "contract_seconds", "fixed_weekdays", "flex_standard_day_seconds") SELECT "tenant_id", "work_system_id", "effective_from", "kind", "start", "end", "break_seconds", "settlement_months", "frame_basis", "contract_seconds", NULL, NULL FROM `work_system_versions`;--> statement-breakpoint
DROP TABLE `work_system_versions`;--> statement-breakpoint
ALTER TABLE `__new_work_system_versions` RENAME TO `work_system_versions`;
--> statement-breakpoint
-- CHECK は行単位、追記・履歴の順序など行をまたぐ条件はトリガーで守る。
CREATE TRIGGER employment_terms_no_update BEFORE UPDATE ON employment_terms FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: employment_terms_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER employment_terms_no_delete BEFORE DELETE ON employment_terms FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: employment_terms_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_assignments_no_update BEFORE UPDATE ON attendance_assignments FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: attendance_assignments_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_assignments_no_delete BEFORE DELETE ON attendance_assignments FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: attendance_assignments_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER work_system_versions_no_update BEFORE UPDATE ON work_system_versions FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_system_versions_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER work_system_versions_no_delete BEFORE DELETE ON work_system_versions FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_system_versions_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER work_rules_no_update BEFORE UPDATE ON work_rules FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_rules_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER work_rules_no_delete BEFORE DELETE ON work_rules FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_rules_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER holiday_calendars_no_update BEFORE UPDATE ON holiday_calendars FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: holiday_calendars_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER holiday_calendars_no_delete BEFORE DELETE ON holiday_calendars FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: holiday_calendars_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER request_corrections_no_update BEFORE UPDATE ON request_corrections FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: request_corrections_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER request_corrections_no_delete BEFORE DELETE ON request_corrections FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: request_corrections_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER request_decisions_no_update BEFORE UPDATE ON request_decisions FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: request_decisions_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER request_decisions_no_delete BEFORE DELETE ON request_decisions FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: request_decisions_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER leave_grants_no_update BEFORE UPDATE ON leave_grants FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: leave_grants_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER leave_grants_no_delete BEFORE DELETE ON leave_grants FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: leave_grants_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER closing_events_no_update BEFORE UPDATE ON closing_events FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: closing_events_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER closing_events_no_delete BEFORE DELETE ON closing_events FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: closing_events_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER closing_results_no_update BEFORE UPDATE ON closing_results FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: closing_results_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER closing_results_no_delete BEFORE DELETE ON closing_results FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: closing_results_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER employment_terms_ordered BEFORE INSERT ON employment_terms FOR EACH ROW WHEN EXISTS (SELECT 1 FROM employment_terms WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id AND effective_from >= NEW.effective_from) OR (SELECT count(*) FROM employment_terms WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id) >= 1000 BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: employment_terms_history_order'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_assignments_ordered BEFORE INSERT ON attendance_assignments FOR EACH ROW WHEN EXISTS (SELECT 1 FROM attendance_assignments WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id AND effective_from >= NEW.effective_from) OR (SELECT count(*) FROM attendance_assignments WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id) >= 1000 BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: attendance_assignments_history_order'); END;
--> statement-breakpoint
CREATE TRIGGER work_system_versions_ordered BEFORE INSERT ON work_system_versions FOR EACH ROW WHEN EXISTS (SELECT 1 FROM work_system_versions WHERE tenant_id = NEW.tenant_id AND work_system_id = NEW.work_system_id AND effective_from >= NEW.effective_from) OR (SELECT count(*) FROM work_system_versions WHERE tenant_id = NEW.tenant_id AND work_system_id = NEW.work_system_id) >= 1000 BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_system_versions_history_order'); END;
--> statement-breakpoint
CREATE TRIGGER work_rules_ordered BEFORE INSERT ON work_rules FOR EACH ROW WHEN EXISTS (SELECT 1 FROM work_rules WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id AND effective_from >= NEW.effective_from) OR (SELECT count(*) FROM work_rules WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id) >= 1000 BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_rules_history_order'); END;
--> statement-breakpoint
CREATE TRIGGER holiday_calendars_ordered BEFORE INSERT ON holiday_calendars FOR EACH ROW WHEN EXISTS (SELECT 1 FROM holiday_calendars WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id AND effective_from >= NEW.effective_from) OR (SELECT count(*) FROM holiday_calendars WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id) >= 1000 BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: holiday_calendars_history_order'); END;
--> statement-breakpoint
CREATE TRIGGER employment_terms_hire BEFORE INSERT ON employment_terms FOR EACH ROW WHEN NOT EXISTS (SELECT 1 FROM employment_terms WHERE tenant_id = NEW.tenant_id AND employee_id = NEW.employee_id) AND NOT EXISTS (SELECT 1 FROM employees WHERE tenant_id = NEW.tenant_id AND id = NEW.employee_id AND hire_date = NEW.effective_from) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: employment_terms_start_at_hire'); END;
--> statement-breakpoint
CREATE TRIGGER work_rules_period_start BEFORE INSERT ON work_rules FOR EACH ROW WHEN CAST(substr(NEW.effective_from,9,2) AS INTEGER) <> CASE WHEN COALESCE((SELECT closing_day FROM work_rules WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id ORDER BY effective_from DESC LIMIT 1), NEW.closing_day) = 0 THEN 1 ELSE COALESCE((SELECT closing_day FROM work_rules WHERE tenant_id = NEW.tenant_id AND workplace_id = NEW.workplace_id ORDER BY effective_from DESC LIMIT 1), NEW.closing_day) + 1 END BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_rules_period_start'); END;
--> statement-breakpoint
CREATE TRIGGER closing_events_ordered BEFORE INSERT ON closing_events FOR EACH ROW WHEN NEW.seq <> (SELECT count(*) + 1 FROM closing_events WHERE tenant_id = NEW.tenant_id AND closing_period_id = NEW.closing_period_id) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: closing_events_sequence'); END;
--> statement-breakpoint
CREATE TRIGGER request_decisions_valid BEFORE INSERT ON request_decisions FOR EACH ROW WHEN NOT EXISTS (SELECT 1 FROM requests WHERE tenant_id = NEW.tenant_id AND id = NEW.request_id AND requested_by <> NEW.decided_by AND required_steps >= NEW.step) OR NEW.step <> (SELECT count(*) + 1 FROM request_decisions WHERE tenant_id = NEW.tenant_id AND request_id = NEW.request_id) OR EXISTS (SELECT 1 FROM request_decisions WHERE tenant_id = NEW.tenant_id AND request_id = NEW.request_id AND decision = 'reject') BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: request_decisions_valid'); END;
--> statement-breakpoint
CREATE TRIGGER request_corrections_valid BEFORE INSERT ON request_corrections FOR EACH ROW WHEN NOT EXISTS (SELECT 1 FROM requests WHERE tenant_id = NEW.tenant_id AND id = NEW.request_id AND type = 'punch_correction') OR NEW.seq <> (SELECT count(*) + 1 FROM request_corrections WHERE tenant_id = NEW.tenant_id AND request_id = NEW.request_id) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: request_corrections_valid'); END;
--> statement-breakpoint
CREATE TRIGGER punch_events_approved BEFORE INSERT ON punch_events FOR EACH ROW WHEN NEW.source = 'correction' AND NOT EXISTS (SELECT 1 FROM requests WHERE tenant_id = NEW.tenant_id AND id = NEW.request_id AND employee_id = NEW.employee_id AND type = 'punch_correction' AND status = 'approved') BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: punch_events_approved_request'); END;
--> statement-breakpoint
CREATE TRIGGER punch_events_target BEFORE INSERT ON punch_events FOR EACH ROW WHEN NEW.supersedes_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM punch_events WHERE tenant_id = NEW.tenant_id AND id = NEW.supersedes_id AND employee_id = NEW.employee_id AND voided = 0) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: punch_events_target'); END;
--> statement-breakpoint
CREATE TRIGGER leave_usages_approved BEFORE INSERT ON leave_usages FOR EACH ROW WHEN NEW.origin = 'request' AND NOT EXISTS (SELECT 1 FROM requests WHERE tenant_id = NEW.tenant_id AND id = NEW.request_id AND employee_id = NEW.employee_id AND type = 'leave' AND status = 'approved' AND date = NEW.date AND leave_unit = NEW.unit AND leave_hours IS NEW.hours) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: leave_usages_approved_request'); END;
--> statement-breakpoint
CREATE TRIGGER personnel_anonymized BEFORE UPDATE ON employee_personnel FOR EACH ROW WHEN OLD.anonymized_at IS NOT NULL BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: personnel_anonymized'); END;
--> statement-breakpoint
CREATE TRIGGER agreements36_filed BEFORE UPDATE ON agreements36 FOR EACH ROW WHEN OLD.filed_on IS NOT NULL BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: agreements36_filed'); END;
--> statement-breakpoint
CREATE TRIGGER requests_immutable BEFORE UPDATE ON requests FOR EACH ROW WHEN OLD.status <> 'pending' OR NEW."id" IS NOT OLD."id" OR NEW."tenant_id" IS NOT OLD."tenant_id" OR NEW."employee_id" IS NOT OLD."employee_id" OR NEW."requested_by" IS NOT OLD."requested_by" OR NEW."type" IS NOT OLD."type" OR NEW."date" IS NOT OLD."date" OR NEW."leave_unit" IS NOT OLD."leave_unit" OR NEW."leave_hours" IS NOT OLD."leave_hours" OR NEW."reason" IS NOT OLD."reason" OR NEW."required_steps" IS NOT OLD."required_steps" OR NEW."created_at" IS NOT OLD."created_at" BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: requests_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER shift_assignments_immutable BEFORE UPDATE ON shift_assignments FOR EACH ROW WHEN OLD.superseded_by IS NOT NULL OR NEW.superseded_by IS NULL OR NEW."id" IS NOT OLD."id" OR NEW."tenant_id" IS NOT OLD."tenant_id" OR NEW."employee_id" IS NOT OLD."employee_id" OR NEW."date" IS NOT OLD."date" OR NEW."start" IS NOT OLD."start" OR NEW."end" IS NOT OLD."end" OR NEW."break_seconds" IS NOT OLD."break_seconds" OR NEW."created_at" IS NOT OLD."created_at" BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: shift_assignments_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER leave_usages_immutable BEFORE UPDATE ON leave_usages FOR EACH ROW WHEN OLD.cancelled_at IS NOT NULL OR NEW.cancelled_at IS NULL OR NEW."id" IS NOT OLD."id" OR NEW."tenant_id" IS NOT OLD."tenant_id" OR NEW."employee_id" IS NOT OLD."employee_id" OR NEW."date" IS NOT OLD."date" OR NEW."unit" IS NOT OLD."unit" OR NEW."hours" IS NOT OLD."hours" OR NEW."origin" IS NOT OLD."origin" OR NEW."request_id" IS NOT OLD."request_id" OR NEW."created_at" IS NOT OLD."created_at" BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: leave_usages_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER agreement36_findings_immutable BEFORE UPDATE ON agreement36_findings FOR EACH ROW WHEN OLD.notified_at IS NOT NULL OR NEW.notified_at IS NULL OR NEW."id" IS NOT OLD."id" OR NEW."tenant_id" IS NOT OLD."tenant_id" OR NEW."agreement_id" IS NOT OLD."agreement_id" OR NEW."employee_id" IS NOT OLD."employee_id" OR NEW."period_start" IS NOT OLD."period_start" OR NEW."code" IS NOT OLD."code" OR NEW."severity" IS NOT OLD."severity" OR NEW."detected_at" IS NOT OLD."detected_at" BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: agreement36_findings_immutable'); END;
--> statement-breakpoint
CREATE TRIGGER punch_events_immutable BEFORE UPDATE ON punch_events FOR EACH ROW WHEN NEW."id" IS NOT OLD."id" OR NEW."tenant_id" IS NOT OLD."tenant_id" OR NEW."employee_id" IS NOT OLD."employee_id" OR NEW."kind" IS NOT OLD."kind" OR NEW."occurred_at" IS NOT OLD."occurred_at" OR NEW."recorded_at" IS NOT OLD."recorded_at" OR NEW."source" IS NOT OLD."source" OR NEW."supersedes_id" IS NOT OLD."supersedes_id" OR NEW."voided" IS NOT OLD."voided" OR NEW."request_id" IS NOT OLD."request_id" OR (NEW.ip IS NOT NULL AND NEW.ip IS NOT OLD.ip) OR (NEW.user_agent IS NOT NULL AND NEW.user_agent IS NOT OLD.user_agent) OR (NEW.lat IS NOT NULL AND NEW.lat IS NOT OLD.lat) OR (NEW.lng IS NOT NULL AND NEW.lng IS NOT OLD.lng) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: punch_events_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER punch_events_no_delete BEFORE DELETE ON punch_events FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: punch_events_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER shift_assignments_no_delete BEFORE DELETE ON shift_assignments FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: shift_assignments_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER leave_usages_no_delete BEFORE DELETE ON leave_usages FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: leave_usages_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER agreement36_findings_no_delete BEFORE DELETE ON agreement36_findings FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: agreement36_findings_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER agreements36_no_delete BEFORE DELETE ON agreements36 FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: agreements36_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER employee_personnel_no_delete BEFORE DELETE ON employee_personnel FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: employee_personnel_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER employment_histories_no_delete BEFORE DELETE ON employment_histories FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: employment_histories_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER attendance_assignment_histories_no_delete BEFORE DELETE ON attendance_assignment_histories FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: attendance_assignment_histories_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER work_rule_histories_no_delete BEFORE DELETE ON work_rule_histories FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_rule_histories_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER holiday_calendar_histories_no_delete BEFORE DELETE ON holiday_calendar_histories FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: holiday_calendar_histories_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER work_systems_no_delete BEFORE DELETE ON work_systems FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: work_systems_no_delete'); END;
--> statement-breakpoint
CREATE TRIGGER closing_periods_no_delete BEFORE DELETE ON closing_periods FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: closing_periods_no_delete'); END;

--> statement-breakpoint
CREATE TRIGGER departments_tree_insert BEFORE INSERT ON departments FOR EACH ROW WHEN EXISTS (WITH RECURSIVE ancestors(id,parent_id,depth) AS (SELECT id,parent_id,1 FROM departments WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id UNION ALL SELECT d.id,d.parent_id,a.depth+1 FROM departments d JOIN ancestors a ON d.id = a.parent_id WHERE d.tenant_id = NEW.tenant_id AND a.depth <= 10) SELECT 1 FROM ancestors WHERE id = NEW.id) OR COALESCE((WITH RECURSIVE ancestors(id,parent_id,depth) AS (SELECT id,parent_id,1 FROM departments WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id UNION ALL SELECT d.id,d.parent_id,a.depth+1 FROM departments d JOIN ancestors a ON d.id = a.parent_id WHERE d.tenant_id = NEW.tenant_id AND a.depth <= 10) SELECT max(depth) FROM ancestors),0) + (WITH RECURSIVE descendants(id,depth) AS (SELECT NEW.id,1 UNION ALL SELECT d.id,s.depth+1 FROM departments d JOIN descendants s ON d.parent_id = s.id WHERE d.tenant_id = NEW.tenant_id AND s.depth <= 10) SELECT max(depth) FROM descendants) > 10 OR EXISTS (SELECT 1 FROM departments WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id AND closed_at IS NOT NULL) OR (NEW.closed_at IS NOT NULL AND EXISTS (SELECT 1 FROM departments WHERE tenant_id = NEW.tenant_id AND parent_id = NEW.id AND closed_at IS NULL)) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: departments_tree'); END;

--> statement-breakpoint
CREATE TRIGGER departments_tree_update BEFORE UPDATE ON departments FOR EACH ROW WHEN EXISTS (WITH RECURSIVE ancestors(id,parent_id,depth) AS (SELECT id,parent_id,1 FROM departments WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id UNION ALL SELECT d.id,d.parent_id,a.depth+1 FROM departments d JOIN ancestors a ON d.id = a.parent_id WHERE d.tenant_id = NEW.tenant_id AND a.depth <= 10) SELECT 1 FROM ancestors WHERE id = NEW.id) OR COALESCE((WITH RECURSIVE ancestors(id,parent_id,depth) AS (SELECT id,parent_id,1 FROM departments WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id UNION ALL SELECT d.id,d.parent_id,a.depth+1 FROM departments d JOIN ancestors a ON d.id = a.parent_id WHERE d.tenant_id = NEW.tenant_id AND a.depth <= 10) SELECT max(depth) FROM ancestors),0) + (WITH RECURSIVE descendants(id,depth) AS (SELECT NEW.id,1 UNION ALL SELECT d.id,s.depth+1 FROM departments d JOIN descendants s ON d.parent_id = s.id WHERE d.tenant_id = NEW.tenant_id AND s.depth <= 10) SELECT max(depth) FROM descendants) > 10 OR EXISTS (SELECT 1 FROM departments WHERE tenant_id = NEW.tenant_id AND id = NEW.parent_id AND closed_at IS NOT NULL) OR (NEW.closed_at IS NOT NULL AND EXISTS (SELECT 1 FROM departments WHERE tenant_id = NEW.tenant_id AND parent_id = NEW.id AND closed_at IS NULL)) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: departments_tree'); END;
--> statement-breakpoint
CREATE TRIGGER departments_closed BEFORE UPDATE ON departments FOR EACH ROW WHEN OLD.closed_at IS NOT NULL BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: departments_closed'); END;
--> statement-breakpoint
CREATE TRIGGER punch_events_payload BEFORE INSERT ON punch_events FOR EACH ROW WHEN NEW.source = 'correction' AND NOT EXISTS (SELECT 1 FROM request_corrections c WHERE c.tenant_id = NEW.tenant_id AND c.request_id = NEW.request_id AND c.target_id IS NEW.supersedes_id AND c.kind = NEW.kind AND ((NEW.voided = 1 AND c.at IS NULL) OR (NEW.voided = 0 AND c.at = NEW.occurred_at))) BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: punch_events_request_payload'); END;

--> statement-breakpoint
INSERT INTO data_revisions (tenant_id, version) SELECT id, 1 FROM tenants;
