ALTER TABLE work_system_versions ADD COLUMN flex_operation_review TEXT;
--> statement-breakpoint
UPDATE schema_version SET version=14 WHERE id=1;
