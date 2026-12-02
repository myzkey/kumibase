CREATE TABLE `idempotency_keys` (
	`tenant_id` text NOT NULL,
	`user_id` text NOT NULL,
	`key` text NOT NULL,
	`request_hash` text NOT NULL,
	`response` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`tenant_id`, `user_id`, `key`),
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "idempotency_keys_key" CHECK(length(key) BETWEEN 1 AND 128 AND key NOT GLOB '*[^A-Za-z0-9._:-]*'),
	CONSTRAINT "idempotency_keys_user" CHECK(length(user_id) = 36 AND substr(user_id,9,1) = '-' AND substr(user_id,14,1) = '-' AND substr(user_id,19,1) = '-' AND substr(user_id,24,1) = '-' AND length(replace(user_id,'-','')) = 32 AND replace(user_id,'-','') NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "idempotency_keys_hash" CHECK(length(request_hash) = 64 AND request_hash NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "idempotency_keys_response" CHECK(length(response) BETWEEN 2 AND 8192 AND json_type(response) = 'object'),
	CONSTRAINT "idempotency_keys_created_at" CHECK(created_at BETWEEN 0 AND 253402300799 AND created_at = CAST(created_at AS BIGINT))
);
