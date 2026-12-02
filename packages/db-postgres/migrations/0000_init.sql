CREATE TABLE "account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limit" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "rate_limit_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "two_factor" (
	"id" text PRIMARY KEY NOT NULL,
	"secret" text NOT NULL,
	"backup_codes" text NOT NULL,
	"user_id" text NOT NULL,
	"verified" boolean DEFAULT true,
	"failed_verification_count" integer DEFAULT 0,
	"locked_until" timestamp
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"two_factor_enabled" boolean DEFAULT false,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" text NOT NULL,
	"occurred_at" bigint NOT NULL,
	"actor_user_id" text,
	"action" text NOT NULL,
	"subject" text NOT NULL,
	"data" text NOT NULL,
	"seq" integer,
	"prev_hash" text,
	"hash" text,
	CONSTRAINT "audit_events_occurred_at" CHECK ("audit_events"."occurred_at" BETWEEN 0 AND 253402300799),
	CONSTRAINT "audit_events_actor" CHECK ("audit_events"."actor_user_id" IS NULL OR ("audit_events"."actor_user_id" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')),
	CONSTRAINT "audit_events_action" CHECK (char_length("audit_events"."action") <= 64 AND "audit_events"."action" ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
	CONSTRAINT "audit_events_subject" CHECK (char_length("audit_events"."subject") <= 100 AND "audit_events"."subject" ~ '^[a-z][a-z_]*:[0-9a-f-]{36}$'),
	CONSTRAINT "audit_events_data" CHECK ("audit_events"."data" IS JSON OBJECT AND octet_length("audit_events"."data") <= 2048),
	CONSTRAINT "audit_events_seal" CHECK (("audit_events"."seq" IS NULL AND "audit_events"."prev_hash" IS NULL AND "audit_events"."hash" IS NULL) OR ("audit_events"."seq" IS NOT NULL AND "audit_events"."prev_hash" IS NOT NULL AND "audit_events"."hash" IS NOT NULL AND "audit_events"."seq" >= 1 AND "audit_events"."prev_hash" ~ '^[0-9a-f]{64}$' AND "audit_events"."hash" ~ '^[0-9a-f]{64}$'))
);
--> statement-breakpoint
CREATE TABLE "audit_heads" (
	"tenant_id" text PRIMARY KEY NOT NULL,
	"seq" integer NOT NULL,
	"hash" text NOT NULL,
	CONSTRAINT "audit_heads_seq" CHECK ("audit_heads"."seq" >= 0),
	CONSTRAINT "audit_heads_hash" CHECK ("audit_heads"."hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "employees" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"employee_code" text NOT NULL,
	"name" text NOT NULL,
	"name_kana" text,
	"hire_date" text NOT NULL,
	"retire_date" text,
	"version" integer NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL,
	CONSTRAINT "employees_id" CHECK ("employees"."id" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
	CONSTRAINT "employees_code" CHECK ("employees"."employee_code" ~ '^[0-9A-Za-z._-]{1,32}$'),
	CONSTRAINT "employees_name" CHECK (char_length("employees"."name") BETWEEN 1 AND 100),
	CONSTRAINT "employees_name_kana" CHECK ("employees"."name_kana" IS NULL OR (char_length("employees"."name_kana") BETWEEN 1 AND 100)),
	CONSTRAINT "employees_hire_date" CHECK ("employees"."hire_date" ~ '^[0-9]{4}-[0-1][0-9]-[0-3][0-9]$'),
	CONSTRAINT "employees_retire_date" CHECK ("employees"."retire_date" IS NULL OR ("employees"."retire_date" ~ '^[0-9]{4}-[0-1][0-9]-[0-3][0-9]$' AND "employees"."retire_date" >= "employees"."hire_date")),
	CONSTRAINT "employees_version" CHECK ("employees"."version" >= 1),
	CONSTRAINT "employees_timestamps" CHECK ("employees"."created_at" BETWEEN 0 AND 253402300799 AND "employees"."updated_at" BETWEEN 0 AND 253402300799 AND "employees"."updated_at" >= "employees"."created_at")
);
--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"email" text NOT NULL,
	"kind" text NOT NULL,
	"employee_id" text,
	"roles" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" bigint NOT NULL,
	"accepted_at" bigint,
	"created_at" bigint NOT NULL,
	CONSTRAINT "invitations_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "invitations_id" CHECK ("invitations"."id" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
	CONSTRAINT "invitations_email" CHECK (char_length("invitations"."email") BETWEEN 3 AND 254 AND strpos("invitations"."email", '@') BETWEEN 2 AND 65 AND "invitations"."email" = lower("invitations"."email")),
	CONSTRAINT "invitations_kind" CHECK ("invitations"."kind" IN ('employee', 'external', 'bootstrap_admin')),
	CONSTRAINT "invitations_roles" CHECK ("invitations"."roles" IS JSON ARRAY AND char_length("invitations"."roles") <= 200),
	CONSTRAINT "invitations_token_hash" CHECK ("invitations"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "invitations_times" CHECK ("invitations"."created_at" BETWEEN 0 AND 253402300799 AND "invitations"."expires_at" BETWEEN 0 AND 253402300799 AND "invitations"."expires_at" > "invitations"."created_at"),
	CONSTRAINT "invitations_accepted_at" CHECK ("invitations"."accepted_at" IS NULL OR ("invitations"."accepted_at" BETWEEN 0 AND 253402300799 AND "invitations"."accepted_at" >= "invitations"."created_at"))
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" text PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"employee_id" text,
	"roles" text NOT NULL,
	"created_at" bigint NOT NULL,
	CONSTRAINT "memberships_id" CHECK ("memberships"."id" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
	CONSTRAINT "memberships_user_id" CHECK ("memberships"."user_id" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
	CONSTRAINT "memberships_kind" CHECK ("memberships"."kind" IN ('employee', 'external')),
	CONSTRAINT "memberships_roles" CHECK ("memberships"."roles" IS JSON ARRAY AND char_length("memberships"."roles") <= 200),
	CONSTRAINT "memberships_created_at" CHECK ("memberships"."created_at" BETWEEN 0 AND 253402300799)
);
--> statement-breakpoint
CREATE TABLE "setup_lock" (
	"id" integer PRIMARY KEY NOT NULL,
	"tenant_id" text NOT NULL,
	CONSTRAINT "setup_lock_single_row" CHECK ("setup_lock"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"enterprise_size" text NOT NULL,
	"created_at" bigint NOT NULL,
	CONSTRAINT "tenants_id" CHECK ("tenants"."id" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
	CONSTRAINT "tenants_name" CHECK (char_length("tenants"."name") BETWEEN 1 AND 100),
	CONSTRAINT "tenants_enterprise_size" CHECK ("tenants"."enterprise_size" IN ('sme', 'large')),
	CONSTRAINT "tenants_created_at" CHECK ("tenants"."created_at" BETWEEN 0 AND 253402300799)
);
--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "two_factor" ADD CONSTRAINT "two_factor_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_heads" ADD CONSTRAINT "audit_heads_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "setup_lock" ADD CONSTRAINT "setup_lock_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_userId_idx" ON "account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_userId_idx" ON "session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "twoFactor_secret_idx" ON "two_factor" USING btree ("secret");--> statement-breakpoint
CREATE INDEX "twoFactor_userId_idx" ON "two_factor" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" USING btree ("identifier");--> statement-breakpoint
CREATE UNIQUE INDEX "audit_events_tenant_seq" ON "audit_events" USING btree ("tenant_id","seq");--> statement-breakpoint
CREATE INDEX "audit_events_unsealed" ON "audit_events" USING btree ("tenant_id","hash");--> statement-breakpoint
CREATE UNIQUE INDEX "employees_tenant_code" ON "employees" USING btree ("tenant_id","employee_code");--> statement-breakpoint
CREATE INDEX "invitations_email" ON "invitations" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_tenant_user" ON "memberships" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE INDEX "memberships_user" ON "memberships" USING btree ("user_id");