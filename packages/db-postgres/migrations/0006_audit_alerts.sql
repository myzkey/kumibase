CREATE TABLE "operational_alerts" (
	"tenant_id" text NOT NULL,
	"alert_key" text NOT NULL,
	"created_at" bigint NOT NULL,
	CONSTRAINT "operational_alerts_tenant_id_alert_key_pk" PRIMARY KEY("tenant_id","alert_key")
);
--> statement-breakpoint
ALTER TABLE "operational_alerts" ADD CONSTRAINT "operational_alerts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE operational_alerts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE operational_alerts FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON operational_alerts USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
