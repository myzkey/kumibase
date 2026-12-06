CREATE TABLE integration_tokens (
tenant_id TEXT NOT NULL,
id TEXT NOT NULL,
owner_user_id TEXT NOT NULL,
name TEXT NOT NULL,
token_hash TEXT NOT NULL,
scopes TEXT NOT NULL,
created_at INTEGER NOT NULL,
expires_at INTEGER NOT NULL,
revoked_at INTEGER,
window_start INTEGER NOT NULL,
request_count INTEGER NOT NULL,
PRIMARY KEY (tenant_id,id),
FOREIGN KEY (tenant_id) REFERENCES tenants(id),
FOREIGN KEY (tenant_id,owner_user_id) REFERENCES memberships(tenant_id,user_id),
CONSTRAINT integration_tokens_valid_0 CHECK ((length(name) BETWEEN 1 AND 100) IS TRUE),
CONSTRAINT integration_tokens_valid_1 CHECK ((length(token_hash)=64) IS TRUE),
CONSTRAINT integration_tokens_valid_2 CHECK ((created_at>=0 AND expires_at>created_at AND expires_at<=created_at+31536000) IS TRUE),
CONSTRAINT integration_tokens_valid_3 CHECK ((revoked_at IS NULL OR revoked_at>=created_at) IS TRUE),
CONSTRAINT integration_tokens_valid_4 CHECK ((window_start>=0 AND request_count BETWEEN 0 AND 60) IS TRUE),
CONSTRAINT integration_tokens_valid_5 CHECK ((json_valid(scopes) AND json_type(scopes)='array' AND length(scopes)<=4096) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE webhook_endpoints (
tenant_id TEXT NOT NULL,
id TEXT NOT NULL,
name TEXT NOT NULL,
url TEXT NOT NULL,
events TEXT NOT NULL,
secret_cipher TEXT NOT NULL,
enabled INTEGER NOT NULL,
version INTEGER NOT NULL,
created_at INTEGER NOT NULL,
PRIMARY KEY (tenant_id,id),
FOREIGN KEY (tenant_id) REFERENCES tenants(id),
CONSTRAINT webhook_endpoints_valid_0 CHECK ((length(name) BETWEEN 1 AND 100) IS TRUE),
CONSTRAINT webhook_endpoints_valid_1 CHECK ((length(url) BETWEEN 10 AND 2048) IS TRUE),
CONSTRAINT webhook_endpoints_valid_2 CHECK ((length(secret_cipher) BETWEEN 1 AND 4096) IS TRUE),
CONSTRAINT webhook_endpoints_valid_3 CHECK ((enabled IN (0,1)) IS TRUE),
CONSTRAINT webhook_endpoints_valid_4 CHECK ((version>=1 AND created_at>=0) IS TRUE),
CONSTRAINT webhook_endpoints_valid_5 CHECK ((json_valid(events) AND json_type(events)='array' AND length(events)<=4096) IS TRUE)
);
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
CREATE TABLE webhook_deliveries (
tenant_id TEXT NOT NULL,
endpoint_id TEXT NOT NULL,
event_id TEXT NOT NULL,
event_type TEXT NOT NULL,
payload TEXT NOT NULL,
endpoint_version INTEGER NOT NULL,
status TEXT NOT NULL,
attempts INTEGER NOT NULL,
created_at INTEGER NOT NULL,
next_attempt_at INTEGER NOT NULL,
lease_id TEXT,
lease_until INTEGER NOT NULL,
last_status INTEGER,
last_error TEXT,
PRIMARY KEY (tenant_id,endpoint_id,event_id),
FOREIGN KEY (tenant_id,endpoint_id) REFERENCES webhook_endpoints(tenant_id,id),
CONSTRAINT webhook_deliveries_valid_0 CHECK ((status IN ('pending','inflight','succeeded','failed','cancelled')) IS TRUE),
CONSTRAINT webhook_deliveries_valid_1 CHECK ((attempts BETWEEN 0 AND 20) IS TRUE),
CONSTRAINT webhook_deliveries_valid_2 CHECK ((endpoint_version>=1) IS TRUE),
CONSTRAINT webhook_deliveries_valid_3 CHECK ((created_at>=0 AND next_attempt_at>=0 AND lease_until>=0) IS TRUE),
CONSTRAINT webhook_deliveries_valid_4 CHECK ((last_status IS NULL OR last_status BETWEEN 100 AND 599) IS TRUE),
CONSTRAINT webhook_deliveries_valid_5 CHECK ((event_type IN ('employee.register','employee.rename','employee.retire','punch.record','punch.correct','punch.void','request.submit','request.approve','request.reject','request.withdraw','closing.close','closing.reopen')) IS TRUE),
CONSTRAINT webhook_deliveries_valid_6 CHECK ((json_valid(payload) AND json_type(payload)='object' AND length(payload)<=4096) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE webhook_attempts (
tenant_id TEXT NOT NULL,
endpoint_id TEXT NOT NULL,
event_id TEXT NOT NULL,
attempt INTEGER NOT NULL,
attempted_at INTEGER NOT NULL,
http_status INTEGER,
error TEXT,
PRIMARY KEY (tenant_id,endpoint_id,event_id,attempt),
FOREIGN KEY (tenant_id,endpoint_id,event_id) REFERENCES webhook_deliveries(tenant_id,endpoint_id,event_id),
CONSTRAINT webhook_attempts_valid_0 CHECK ((attempt BETWEEN 1 AND 20) IS TRUE),
CONSTRAINT webhook_attempts_valid_1 CHECK ((attempted_at>=0) IS TRUE),
CONSTRAINT webhook_attempts_valid_2 CHECK ((http_status IS NULL OR http_status BETWEEN 100 AND 599) IS TRUE)
);
--> statement-breakpoint
CREATE INDEX webhook_deliveries_due ON webhook_deliveries(tenant_id,status,next_attempt_at,lease_until);
--> statement-breakpoint
UPDATE schema_version SET version=15 WHERE id=1;
