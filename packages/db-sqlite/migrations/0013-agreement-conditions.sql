CREATE TABLE `agreement_conditions` (
	`tenant_id` text NOT NULL,
	`agreement_id` text NOT NULL,
	`version` integer NOT NULL,
	`conditions` text NOT NULL,
	`reference` text NOT NULL,
	`reason` text NOT NULL,
	`recorded_at` integer NOT NULL,
	`recorded_by` text NOT NULL,
	PRIMARY KEY(`tenant_id`, `agreement_id`, `version`),
	FOREIGN KEY (`tenant_id`,`agreement_id`) REFERENCES `agreements36`(`tenant_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "agreement_conditions_version" CHECK(version BETWEEN 1 AND 9007199254740991 AND version=CAST(version AS BIGINT)),
	CONSTRAINT "agreement_conditions_time" CHECK(recorded_at BETWEEN 0 AND 253402300799 AND recorded_at=CAST(recorded_at AS BIGINT)),
	CONSTRAINT "agreement_conditions_actor" CHECK((length(recorded_by)=36 AND substr(recorded_by,9,1)='-' AND substr(recorded_by,14,1)='-' AND substr(recorded_by,19,1)='-' AND substr(recorded_by,24,1)='-' AND length(replace(recorded_by,'-',''))=32 AND replace(recorded_by,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE),
	CONSTRAINT "agreement_conditions_reference" CHECK(length(trim(reference)) BETWEEN 1 AND 1000 AND length(reference) <= 1000),
	CONSTRAINT "agreement_conditions_reason" CHECK(length(trim(reason)) BETWEEN 1 AND 1000 AND length(reason) <= 1000),
	CONSTRAINT "agreement_conditions_json" CHECK((length(conditions) <= 1048576 AND json_valid(conditions) AND json_type(conditions)='object' AND json_type(conditions,'$.employeeIds') IN ('array','null')) IS TRUE)
);

--> statement-breakpoint
CREATE TRIGGER agreement_conditions_no_update BEFORE UPDATE ON agreement_conditions BEGIN SELECT RAISE(ABORT,'agreement_conditions_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER agreement_conditions_no_delete BEFORE DELETE ON agreement_conditions BEGIN SELECT RAISE(ABORT,'agreement_conditions_append_only'); END;
--> statement-breakpoint
CREATE TRIGGER agreement_conditions_insert_guard BEFORE INSERT ON agreement_conditions BEGIN
    SELECT CASE WHEN NEW.version <> (SELECT COALESCE(MAX(version),0)+1 FROM agreement_conditions WHERE tenant_id=NEW.tenant_id AND agreement_id=NEW.agreement_id) THEN RAISE(ABORT,'agreement_conditions_stale_version') END;
    SELECT CASE WHEN NEW.recorded_at < COALESCE((SELECT MAX(recorded_at) FROM agreement_conditions WHERE tenant_id=NEW.tenant_id AND agreement_id=NEW.agreement_id),0) OR NEW.recorded_at < (SELECT created_at FROM agreements36 WHERE tenant_id=NEW.tenant_id AND id=NEW.agreement_id) THEN RAISE(ABORT,'agreement_conditions_time_reversed') END;
    SELECT CASE WHEN EXISTS(SELECT 1 FROM json_each(NEW.conditions,'$.employeeIds') person WHERE json_type(NEW.conditions,'$.employeeIds')='array' AND (person.value IS NULL OR NOT EXISTS(SELECT 1 FROM employees WHERE tenant_id=NEW.tenant_id AND id=person.value))) THEN RAISE(ABORT,'agreement_conditions_employee_scope') END;
  END;
--> statement-breakpoint
UPDATE schema_version SET version=13 WHERE id=1;
