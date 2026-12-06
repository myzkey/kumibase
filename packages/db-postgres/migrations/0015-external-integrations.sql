CREATE TABLE integration_tokens (
tenant_id TEXT NOT NULL,
id TEXT NOT NULL,
owner_user_id TEXT NOT NULL,
name TEXT NOT NULL,
token_hash TEXT NOT NULL,
scopes TEXT NOT NULL,
created_at BIGINT NOT NULL,
expires_at BIGINT NOT NULL,
revoked_at BIGINT,
window_start BIGINT NOT NULL,
request_count BIGINT NOT NULL,
PRIMARY KEY (tenant_id,id),
FOREIGN KEY (tenant_id) REFERENCES tenants(id),
FOREIGN KEY (tenant_id,owner_user_id) REFERENCES memberships(tenant_id,user_id),
CONSTRAINT integration_tokens_valid_0 CHECK ((length(name) BETWEEN 1 AND 100) IS TRUE),
CONSTRAINT integration_tokens_valid_1 CHECK ((length(token_hash)=64) IS TRUE),
CONSTRAINT integration_tokens_valid_2 CHECK ((created_at>=0 AND expires_at>created_at AND expires_at<=created_at+31536000) IS TRUE),
CONSTRAINT integration_tokens_valid_3 CHECK ((revoked_at IS NULL OR revoked_at>=created_at) IS TRUE),
CONSTRAINT integration_tokens_valid_4 CHECK ((window_start>=0 AND request_count BETWEEN 0 AND 60) IS TRUE),
CONSTRAINT integration_tokens_valid_5 CHECK ((jsonb_typeof(scopes::jsonb)='array' AND length(scopes)<=4096) IS TRUE)
);
--> statement-breakpoint
ALTER TABLE integration_tokens ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE integration_tokens FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON integration_tokens USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')) WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),''));
--> statement-breakpoint
CREATE TABLE webhook_endpoints (
tenant_id TEXT NOT NULL,
id TEXT NOT NULL,
name TEXT NOT NULL,
url TEXT NOT NULL,
events TEXT NOT NULL,
secret_cipher TEXT NOT NULL,
enabled BIGINT NOT NULL,
version BIGINT NOT NULL,
created_at BIGINT NOT NULL,
PRIMARY KEY (tenant_id,id),
FOREIGN KEY (tenant_id) REFERENCES tenants(id),
CONSTRAINT webhook_endpoints_valid_0 CHECK ((length(name) BETWEEN 1 AND 100) IS TRUE),
CONSTRAINT webhook_endpoints_valid_1 CHECK ((length(url) BETWEEN 10 AND 2048) IS TRUE),
CONSTRAINT webhook_endpoints_valid_2 CHECK ((length(secret_cipher) BETWEEN 1 AND 4096) IS TRUE),
CONSTRAINT webhook_endpoints_valid_3 CHECK ((enabled IN (0,1)) IS TRUE),
CONSTRAINT webhook_endpoints_valid_4 CHECK ((version>=1 AND created_at>=0) IS TRUE),
CONSTRAINT webhook_endpoints_valid_5 CHECK ((jsonb_typeof(events::jsonb)='array' AND length(events)<=4096) IS TRUE)
);
--> statement-breakpoint
ALTER TABLE webhook_endpoints ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE webhook_endpoints FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON webhook_endpoints USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')) WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),''));
--> statement-breakpoint
CREATE TABLE webhook_subscriptions (
tenant_id TEXT NOT NULL,
endpoint_id TEXT NOT NULL,
event_type TEXT NOT NULL,
PRIMARY KEY (tenant_id,endpoint_id,event_type),
FOREIGN KEY (tenant_id,endpoint_id) REFERENCES webhook_endpoints(tenant_id,id),
CONSTRAINT webhook_subscriptions_valid_0 CHECK ((event_type IN ('employee.register','employee.rename','employee.retire','punch.record','punch.correct','punch.void','request.submit','request.approve','request.reject','request.withdraw','closing.close','closing.reopen')) IS TRUE)
);
--> statement-breakpoint
ALTER TABLE webhook_subscriptions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE webhook_subscriptions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON webhook_subscriptions USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')) WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),''));
--> statement-breakpoint
CREATE TABLE webhook_deliveries (
tenant_id TEXT NOT NULL,
endpoint_id TEXT NOT NULL,
event_id TEXT NOT NULL,
event_type TEXT NOT NULL,
payload TEXT NOT NULL,
endpoint_version BIGINT NOT NULL,
status TEXT NOT NULL,
attempts BIGINT NOT NULL,
created_at BIGINT NOT NULL,
next_attempt_at BIGINT NOT NULL,
lease_id TEXT,
lease_until BIGINT NOT NULL,
last_status BIGINT,
last_error TEXT,
PRIMARY KEY (tenant_id,endpoint_id,event_id),
FOREIGN KEY (tenant_id,endpoint_id) REFERENCES webhook_endpoints(tenant_id,id),
CONSTRAINT webhook_deliveries_valid_0 CHECK ((status IN ('pending','inflight','succeeded','failed','cancelled')) IS TRUE),
CONSTRAINT webhook_deliveries_valid_1 CHECK ((attempts BETWEEN 0 AND 20) IS TRUE),
CONSTRAINT webhook_deliveries_valid_2 CHECK ((endpoint_version>=1) IS TRUE),
CONSTRAINT webhook_deliveries_valid_3 CHECK ((created_at>=0 AND next_attempt_at>=0 AND lease_until>=0) IS TRUE),
CONSTRAINT webhook_deliveries_valid_4 CHECK ((last_status IS NULL OR last_status BETWEEN 100 AND 599) IS TRUE),
CONSTRAINT webhook_deliveries_valid_5 CHECK ((event_type IN ('employee.register','employee.rename','employee.retire','punch.record','punch.correct','punch.void','request.submit','request.approve','request.reject','request.withdraw','closing.close','closing.reopen')) IS TRUE),
CONSTRAINT webhook_deliveries_valid_6 CHECK ((jsonb_typeof(payload::jsonb)='object' AND length(payload)<=4096) IS TRUE)
);
--> statement-breakpoint
ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE webhook_deliveries FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON webhook_deliveries USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')) WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),''));
--> statement-breakpoint
CREATE TABLE webhook_attempts (
tenant_id TEXT NOT NULL,
endpoint_id TEXT NOT NULL,
event_id TEXT NOT NULL,
attempt BIGINT NOT NULL,
attempted_at BIGINT NOT NULL,
http_status BIGINT,
error TEXT,
PRIMARY KEY (tenant_id,endpoint_id,event_id,attempt),
FOREIGN KEY (tenant_id,endpoint_id,event_id) REFERENCES webhook_deliveries(tenant_id,endpoint_id,event_id),
CONSTRAINT webhook_attempts_valid_0 CHECK ((attempt BETWEEN 1 AND 20) IS TRUE),
CONSTRAINT webhook_attempts_valid_1 CHECK ((attempted_at>=0) IS TRUE),
CONSTRAINT webhook_attempts_valid_2 CHECK ((http_status IS NULL OR http_status BETWEEN 100 AND 599) IS TRUE)
);
--> statement-breakpoint
ALTER TABLE webhook_attempts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE webhook_attempts FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON webhook_attempts USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')) WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),''));
--> statement-breakpoint
CREATE INDEX webhook_deliveries_due ON webhook_deliveries(tenant_id,status,next_attempt_at,lease_until);
--> statement-breakpoint
UPDATE schema_version SET version=15 WHERE id=1;
