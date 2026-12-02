CREATE TABLE `__new_invitations` (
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
	FOREIGN KEY (`tenant_id`,`employee_id`) REFERENCES `employees`(`tenant_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "invitations_id" CHECK(length("__new_invitations"."id") = 36 AND "__new_invitations"."id" NOT GLOB '*[^0-9a-f-]*'),
	CONSTRAINT "invitations_email" CHECK(length("__new_invitations"."email") BETWEEN 3 AND 254 AND instr("__new_invitations"."email", '@') BETWEEN 2 AND 65 AND "__new_invitations"."email" = lower("__new_invitations"."email")),
	CONSTRAINT "invitations_kind" CHECK("__new_invitations"."kind" IN ('employee', 'external', 'bootstrap_admin')),
	CONSTRAINT "invitations_roles" CHECK(json_valid("__new_invitations"."roles") AND json_type("__new_invitations"."roles") = 'array' AND length("__new_invitations"."roles") <= 200),
	CONSTRAINT "invitations_token_hash" CHECK(length("__new_invitations"."token_hash") = 64 AND "__new_invitations"."token_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "invitations_times" CHECK("__new_invitations"."created_at" BETWEEN 0 AND 253402300799 AND "__new_invitations"."expires_at" BETWEEN 0 AND 253402300799 AND "__new_invitations"."expires_at" > "__new_invitations"."created_at"),
	CONSTRAINT "invitations_accepted_at" CHECK("__new_invitations"."accepted_at" IS NULL OR ("__new_invitations"."accepted_at" BETWEEN 0 AND 253402300799 AND "__new_invitations"."accepted_at" >= "__new_invitations"."created_at"))
);
--> statement-breakpoint
INSERT INTO `__new_invitations`("id", "tenant_id", "email", "kind", "employee_id", "roles", "token_hash", "expires_at", "accepted_at", "created_at") SELECT "id", "tenant_id", "email", "kind", "employee_id", "roles", "token_hash", "expires_at", "accepted_at", "created_at" FROM `invitations`;
--> statement-breakpoint
DROP TABLE `invitations`;
--> statement-breakpoint
ALTER TABLE `__new_invitations` RENAME TO `invitations`;
--> statement-breakpoint
CREATE UNIQUE INDEX `invitations_token_hash_unique` ON `invitations` (`token_hash`);
--> statement-breakpoint
CREATE INDEX `invitations_email` ON `invitations` (`email`);
--> statement-breakpoint
CREATE TABLE `__new_memberships` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`employee_id` text,
	`roles` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`suspended_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tenant_id`,`employee_id`) REFERENCES `employees`(`tenant_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "memberships_id" CHECK(length("__new_memberships"."id") = 36 AND "__new_memberships"."id" NOT GLOB '*[^0-9a-f-]*'),
	CONSTRAINT "memberships_user_id" CHECK(length("__new_memberships"."user_id") = 36 AND "__new_memberships"."user_id" NOT GLOB '*[^0-9a-f-]*'),
	CONSTRAINT "memberships_kind" CHECK("__new_memberships"."kind" IN ('employee', 'external')),
	CONSTRAINT "memberships_roles" CHECK(json_valid("__new_memberships"."roles") AND json_type("__new_memberships"."roles") = 'array' AND length("__new_memberships"."roles") <= 200),
	CONSTRAINT "memberships_created_at" CHECK("__new_memberships"."created_at" BETWEEN 0 AND 253402300799)
);
--> statement-breakpoint
INSERT INTO `__new_memberships`("id", "tenant_id", "user_id", "kind", "employee_id", "roles", "version", "suspended_at", "created_at") SELECT "id", "tenant_id", "user_id", "kind", "employee_id", "roles", "version", "suspended_at", "created_at" FROM `memberships`;
--> statement-breakpoint
DROP TABLE `memberships`;
--> statement-breakpoint
ALTER TABLE `__new_memberships` RENAME TO `memberships`;
--> statement-breakpoint
CREATE UNIQUE INDEX `memberships_tenant_user` ON `memberships` (`tenant_id`,`user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `memberships_tenant_employee` ON `memberships` (`tenant_id`,`employee_id`);
--> statement-breakpoint
CREATE INDEX `memberships_user` ON `memberships` (`user_id`);

--> statement-breakpoint
UPDATE schema_version SET version=11 WHERE id=1;
