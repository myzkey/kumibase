CREATE TABLE `absence_records` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`employee_id` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`unit` text NOT NULL,
	`seconds_per_day` integer,
	`policy` text NOT NULL,
	`reviewed_by` text NOT NULL,
	`reviewed_at` integer NOT NULL,
	`cancelled_at` integer,
	FOREIGN KEY (`tenant_id`,`employee_id`) REFERENCES `employees`(`tenant_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "absence_records_period" CHECK(start_date <= end_date),
	CONSTRAINT "absence_records_unit" CHECK((unit = 'day' AND seconds_per_day IS NULL) OR (unit = 'hours' AND seconds_per_day BETWEEN 3600 AND 86400 AND seconds_per_day % 3600 = 0)),
	CONSTRAINT "absence_records_times" CHECK(reviewed_at BETWEEN 0 AND 253402300799 AND (cancelled_at IS NULL OR cancelled_at >= reviewed_at))
);

--> statement-breakpoint
CREATE TRIGGER absence_records_no_delete BEFORE DELETE ON absence_records BEGIN SELECT RAISE(ABORT,'CHECK constraint failed: absence_records_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER absence_records_cancel_only BEFORE UPDATE ON absence_records WHEN OLD.cancelled_at IS NOT NULL OR NEW.cancelled_at IS NULL OR NEW.id IS NOT OLD.id OR NEW.tenant_id IS NOT OLD.tenant_id OR NEW.employee_id IS NOT OLD.employee_id OR NEW.start_date IS NOT OLD.start_date OR NEW.end_date IS NOT OLD.end_date OR NEW.unit IS NOT OLD.unit OR NEW.seconds_per_day IS NOT OLD.seconds_per_day OR NEW.policy IS NOT OLD.policy OR NEW.reviewed_by IS NOT OLD.reviewed_by OR NEW.reviewed_at IS NOT OLD.reviewed_at BEGIN SELECT RAISE(ABORT,'CHECK constraint failed: absence_records_immutable'); END;
