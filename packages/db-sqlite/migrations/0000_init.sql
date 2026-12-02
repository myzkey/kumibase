CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `account_userId_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE TABLE `rate_limit` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`count` integer NOT NULL,
	`last_request` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rate_limit_key_unique` ON `rate_limit` (`key`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE INDEX `session_userId_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `two_factor` (
	`id` text PRIMARY KEY NOT NULL,
	`secret` text NOT NULL,
	`backup_codes` text NOT NULL,
	`user_id` text NOT NULL,
	`verified` integer DEFAULT true,
	`failed_verification_count` integer DEFAULT 0,
	`locked_until` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `twoFactor_secret_idx` ON `two_factor` (`secret`);--> statement-breakpoint
CREATE INDEX `twoFactor_userId_idx` ON `two_factor` (`user_id`);--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`two_factor_enabled` integer DEFAULT false
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);--> statement-breakpoint
CREATE TABLE `audit_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tenant_id` text NOT NULL,
	`occurred_at` integer NOT NULL,
	`actor_user_id` text,
	`action` text NOT NULL,
	`subject` text NOT NULL,
	`data` text NOT NULL,
	`seq` integer,
	`prev_hash` text,
	`hash` text,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "audit_events_occurred_at" CHECK("audit_events"."occurred_at" BETWEEN 0 AND 253402300799),
	CONSTRAINT "audit_events_actor" CHECK("audit_events"."actor_user_id" IS NULL OR (length("audit_events"."actor_user_id") = 36 AND "audit_events"."actor_user_id" NOT GLOB '*[^0-9a-f-]*')),
	CONSTRAINT "audit_events_action" CHECK(length("audit_events"."action") BETWEEN 3 AND 64 AND "audit_events"."action" GLOB '[a-z]*.[a-z]*' AND "audit_events"."action" NOT GLOB '*[^a-z._]*'),
	CONSTRAINT "audit_events_subject" CHECK(length("audit_events"."subject") BETWEEN 3 AND 100 AND "audit_events"."subject" GLOB '[a-z]*:*'),
	CONSTRAINT "audit_events_data" CHECK(json_valid("audit_events"."data") AND json_type("audit_events"."data") = 'object' AND length("audit_events"."data") <= 2048),
	CONSTRAINT "audit_events_seal" CHECK(("audit_events"."seq" IS NULL AND "audit_events"."prev_hash" IS NULL AND "audit_events"."hash" IS NULL) OR ("audit_events"."seq" IS NOT NULL AND "audit_events"."prev_hash" IS NOT NULL AND "audit_events"."hash" IS NOT NULL AND "audit_events"."seq" >= 1 AND length("audit_events"."prev_hash") = 64 AND "audit_events"."prev_hash" NOT GLOB '*[^0-9a-f]*' AND length("audit_events"."hash") = 64 AND "audit_events"."hash" NOT GLOB '*[^0-9a-f]*'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `audit_events_tenant_seq` ON `audit_events` (`tenant_id`,`seq`);--> statement-breakpoint
CREATE INDEX `audit_events_unsealed` ON `audit_events` (`tenant_id`,`hash`);--> statement-breakpoint
CREATE TABLE `audit_heads` (
	`tenant_id` text PRIMARY KEY NOT NULL,
	`seq` integer NOT NULL,
	`hash` text NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "audit_heads_seq" CHECK("audit_heads"."seq" >= 0),
	CONSTRAINT "audit_heads_hash" CHECK(length("audit_heads"."hash") = 64 AND "audit_heads"."hash" NOT GLOB '*[^0-9a-f]*')
);
--> statement-breakpoint
CREATE TABLE `employees` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`employee_code` text NOT NULL,
	`name` text NOT NULL,
	`name_kana` text,
	`hire_date` text NOT NULL,
	`retire_date` text,
	`version` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "employees_id" CHECK(length("employees"."id") = 36 AND "employees"."id" NOT GLOB '*[^0-9a-f-]*'),
	CONSTRAINT "employees_code" CHECK(length("employees"."employee_code") BETWEEN 1 AND 32 AND "employees"."employee_code" NOT GLOB '*[^0-9A-Za-z._-]*'),
	CONSTRAINT "employees_name" CHECK(length("employees"."name") BETWEEN 1 AND 100),
	CONSTRAINT "employees_name_kana" CHECK("employees"."name_kana" IS NULL OR (length("employees"."name_kana") BETWEEN 1 AND 100)),
	CONSTRAINT "employees_hire_date" CHECK("employees"."hire_date" GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
	CONSTRAINT "employees_retire_date" CHECK("employees"."retire_date" IS NULL OR ("employees"."retire_date" GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]' AND "employees"."retire_date" >= "employees"."hire_date")),
	CONSTRAINT "employees_version" CHECK("employees"."version" >= 1),
	CONSTRAINT "employees_timestamps" CHECK("employees"."created_at" BETWEEN 0 AND 253402300799 AND "employees"."updated_at" BETWEEN 0 AND 253402300799 AND "employees"."updated_at" >= "employees"."created_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `employees_tenant_code` ON `employees` (`tenant_id`,`employee_code`);--> statement-breakpoint
CREATE TABLE `invitations` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`email` text NOT NULL,
	`kind` text NOT NULL,
	`employee_id` text,
	`roles` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`accepted_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "invitations_id" CHECK(length("invitations"."id") = 36 AND "invitations"."id" NOT GLOB '*[^0-9a-f-]*'),
	CONSTRAINT "invitations_email" CHECK(length("invitations"."email") BETWEEN 3 AND 254 AND instr("invitations"."email", '@') BETWEEN 2 AND 65 AND "invitations"."email" = lower("invitations"."email")),
	CONSTRAINT "invitations_kind" CHECK("invitations"."kind" IN ('employee', 'external', 'bootstrap_admin')),
	CONSTRAINT "invitations_roles" CHECK(json_valid("invitations"."roles") AND json_type("invitations"."roles") = 'array' AND length("invitations"."roles") <= 200),
	CONSTRAINT "invitations_token_hash" CHECK(length("invitations"."token_hash") = 64 AND "invitations"."token_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "invitations_times" CHECK("invitations"."created_at" BETWEEN 0 AND 253402300799 AND "invitations"."expires_at" BETWEEN 0 AND 253402300799 AND "invitations"."expires_at" > "invitations"."created_at"),
	CONSTRAINT "invitations_accepted_at" CHECK("invitations"."accepted_at" IS NULL OR ("invitations"."accepted_at" BETWEEN 0 AND 253402300799 AND "invitations"."accepted_at" >= "invitations"."created_at"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invitations_token_hash_unique` ON `invitations` (`token_hash`);--> statement-breakpoint
CREATE INDEX `invitations_email` ON `invitations` (`email`);--> statement-breakpoint
CREATE TABLE `memberships` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`employee_id` text,
	`roles` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "memberships_id" CHECK(length("memberships"."id") = 36 AND "memberships"."id" NOT GLOB '*[^0-9a-f-]*'),
	CONSTRAINT "memberships_user_id" CHECK(length("memberships"."user_id") = 36 AND "memberships"."user_id" NOT GLOB '*[^0-9a-f-]*'),
	CONSTRAINT "memberships_kind" CHECK("memberships"."kind" IN ('employee', 'external')),
	CONSTRAINT "memberships_roles" CHECK(json_valid("memberships"."roles") AND json_type("memberships"."roles") = 'array' AND length("memberships"."roles") <= 200),
	CONSTRAINT "memberships_created_at" CHECK("memberships"."created_at" BETWEEN 0 AND 253402300799)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `memberships_tenant_user` ON `memberships` (`tenant_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `memberships_user` ON `memberships` (`user_id`);--> statement-breakpoint
CREATE TABLE `setup_lock` (
	`id` integer PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "setup_lock_single_row" CHECK("setup_lock"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `tenants` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`enterprise_size` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "tenants_id" CHECK(length("tenants"."id") = 36 AND "tenants"."id" NOT GLOB '*[^0-9a-f-]*'),
	CONSTRAINT "tenants_name" CHECK(length("tenants"."name") BETWEEN 1 AND 100),
	CONSTRAINT "tenants_enterprise_size" CHECK("tenants"."enterprise_size" IN ('sme', 'large')),
	CONSTRAINT "tenants_created_at" CHECK("tenants"."created_at" BETWEEN 0 AND 253402300799)
);
--> statement-breakpoint
CREATE TABLE `tx_guard` (
	`ok` integer NOT NULL,
	CONSTRAINT "tx_guard_ok" CHECK("tx_guard"."ok" = 1)
);
