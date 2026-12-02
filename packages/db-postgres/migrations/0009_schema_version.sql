CREATE TABLE "schema_version" (
	"id" integer PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	CONSTRAINT "schema_version_one" CHECK ("schema_version"."id" = 1 AND "schema_version"."version" >= 1)
);

--> statement-breakpoint
INSERT INTO schema_version(id,version) VALUES (1,9);
