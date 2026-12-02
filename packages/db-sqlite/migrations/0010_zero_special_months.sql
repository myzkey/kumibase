-- 子行を同一transaction内で退避し、DROPの遅延FKカウンタを発生させない。
CREATE TABLE __preserved_agreement36_findings AS SELECT * FROM agreement36_findings;
--> statement-breakpoint
DROP TRIGGER IF EXISTS agreement36_findings_no_delete;
--> statement-breakpoint
DELETE FROM agreement36_findings;
--> statement-breakpoint
DROP TRIGGER IF EXISTS agreements36_filed;
--> statement-breakpoint
DROP TRIGGER IF EXISTS agreements36_no_delete;
--> statement-breakpoint
CREATE TABLE `__new_agreements36` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`workplace_id` text NOT NULL,
	`period_start` text NOT NULL,
	`general_monthly` integer NOT NULL,
	`general_annual` integer NOT NULL,
	`special_monthly` integer,
	`special_annual` integer,
	`special_max_months` integer,
	`yearly_variable` integer NOT NULL,
	`filed_on` text,
	`version` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tenant_id`,`workplace_id`) REFERENCES `workplaces`(`tenant_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "agreements36_id" CHECK((length(id) = 36 AND substr(id,9,1) = '-' AND substr(id,14,1) = '-' AND substr(id,19,1) = '-' AND substr(id,24,1) = '-' AND length(replace(id,'-','')) = 32 AND replace(id,'-','') NOT GLOB '*[^0-9a-f]*') IS TRUE),
	CONSTRAINT "agreements36_period_start" CHECK((period_start GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(period_start,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(period_start,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(period_start,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(period_start,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(period_start,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(period_start,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(period_start,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(period_start,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END) IS TRUE),
	CONSTRAINT "agreements36_general" CHECK((general_monthly BETWEEN 1 AND 2678400 AND general_monthly = CAST(general_monthly AS BIGINT) AND general_annual BETWEEN 1 AND 31622400 AND general_annual = CAST(general_annual AS BIGINT) AND general_monthly <= general_annual) IS TRUE),
	CONSTRAINT "agreements36_special" CHECK(((special_monthly IS NULL AND special_annual IS NULL AND special_max_months IS NULL) OR (special_monthly IS NOT NULL AND special_annual IS NOT NULL AND special_max_months IS NOT NULL AND special_monthly BETWEEN 1 AND 2678400 AND special_monthly = CAST(special_monthly AS BIGINT) AND special_monthly > general_monthly AND special_annual BETWEEN 1 AND 31622400 AND special_annual = CAST(special_annual AS BIGINT) AND special_annual >= general_annual AND special_max_months BETWEEN 0 AND 12 AND special_max_months = CAST(special_max_months AS BIGINT))) IS TRUE),
	CONSTRAINT "agreements36_yearly_variable" CHECK((yearly_variable IN (0,1)) IS TRUE),
	CONSTRAINT "agreements36_filed_on" CHECK((filed_on IS NULL OR (filed_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND CAST(substr(filed_on,1,4) AS INTEGER) BETWEEN 1000 AND 9999 AND CAST(substr(filed_on,6,2) AS INTEGER) BETWEEN 1 AND 12 AND CAST(substr(filed_on,9,2) AS INTEGER) BETWEEN 1 AND CASE WHEN CAST(substr(filed_on,6,2) AS INTEGER) = 2 THEN CASE WHEN CAST(substr(filed_on,1,4) AS INTEGER) % 4 = 0 AND (CAST(substr(filed_on,1,4) AS INTEGER) % 100 <> 0 OR CAST(substr(filed_on,1,4) AS INTEGER) % 400 = 0) THEN 29 ELSE 28 END WHEN CAST(substr(filed_on,6,2) AS INTEGER) IN (4,6,9,11) THEN 30 ELSE 31 END AND filed_on < (CAST(CAST(substr(period_start,1,4) AS INTEGER) + 1 AS TEXT) || '-' || CASE WHEN substr(period_start,6) = '02-29' THEN '02-28' ELSE substr(period_start,6) END))) IS TRUE),
	CONSTRAINT "agreements36_version" CHECK((version BETWEEN 1 AND 9007199254740991 AND version = CAST(version AS BIGINT)) IS TRUE),
	CONSTRAINT "agreements36_timestamps" CHECK((created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT) AND updated_at BETWEEN 0 AND 253402300799 AND updated_at = CAST(updated_at AS BIGINT) AND updated_at >= created_at) IS TRUE)
);
--> statement-breakpoint
INSERT INTO `__new_agreements36`("id", "tenant_id", "workplace_id", "period_start", "general_monthly", "general_annual", "special_monthly", "special_annual", "special_max_months", "yearly_variable", "filed_on", "version", "created_at", "updated_at") SELECT "id", "tenant_id", "workplace_id", "period_start", "general_monthly", "general_annual", "special_monthly", "special_annual", "special_max_months", "yearly_variable", "filed_on", "version", "created_at", "updated_at" FROM `agreements36`;
--> statement-breakpoint
DROP TABLE `agreements36`;
--> statement-breakpoint
ALTER TABLE `__new_agreements36` RENAME TO `agreements36`;
--> statement-breakpoint
CREATE UNIQUE INDEX `agreements36_tenant_id_id` ON `agreements36` (`tenant_id`,`id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `agreements36_tenant_id_workplace_id_period_start` ON `agreements36` (`tenant_id`,`workplace_id`,`period_start`);
--> statement-breakpoint
CREATE TRIGGER agreements36_filed BEFORE UPDATE ON agreements36 FOR EACH ROW WHEN OLD.filed_on IS NOT NULL BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: agreements36_filed'); END;
--> statement-breakpoint
CREATE TRIGGER agreements36_no_delete BEFORE DELETE ON agreements36 FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: agreements36_no_delete'); END;
--> statement-breakpoint
UPDATE schema_version SET version = 10 WHERE id = 1;

--> statement-breakpoint
INSERT INTO agreement36_findings (id,tenant_id,agreement_id,employee_id,period_start,code,severity,detected_at,notified_at) SELECT id,tenant_id,agreement_id,employee_id,period_start,code,severity,detected_at,notified_at FROM __preserved_agreement36_findings;
--> statement-breakpoint
DROP TABLE __preserved_agreement36_findings;
--> statement-breakpoint
CREATE TRIGGER agreement36_findings_no_delete BEFORE DELETE ON agreement36_findings FOR EACH ROW WHEN TRUE BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: agreement36_findings_no_delete'); END;
