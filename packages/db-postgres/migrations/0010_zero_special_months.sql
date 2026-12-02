ALTER TABLE "agreements36" DROP CONSTRAINT "agreements36_special";--> statement-breakpoint
ALTER TABLE "agreements36" ADD CONSTRAINT "agreements36_special" CHECK (((special_monthly IS NULL AND special_annual IS NULL AND special_max_months IS NULL) OR (special_monthly IS NOT NULL AND special_annual IS NOT NULL AND special_max_months IS NOT NULL AND special_monthly BETWEEN 1 AND 2678400 AND special_monthly = CAST(special_monthly AS BIGINT) AND special_monthly > general_monthly AND special_annual BETWEEN 1 AND 31622400 AND special_annual = CAST(special_annual AS BIGINT) AND special_annual >= general_annual AND special_max_months BETWEEN 0 AND 12 AND special_max_months = CAST(special_max_months AS BIGINT))) IS TRUE);
--> statement-breakpoint
UPDATE schema_version SET version = 10 WHERE id=1;
