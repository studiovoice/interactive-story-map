CREATE TABLE "issues" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"lcsh_heading" text,
	"lcsh_uri" text,
	"description" text DEFAULT '' NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "space_types" (
	"id" text PRIMARY KEY NOT NULL,
	"term" text NOT NULL,
	"label" text NOT NULL,
	"group" text NOT NULL,
	"access" text DEFAULT '' NOT NULL,
	"definition" text DEFAULT '' NOT NULL,
	"use_note" text DEFAULT '' NOT NULL,
	"source" text NOT NULL,
	"source_id" text,
	"uri" text,
	"position" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "issue_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
CREATE INDEX "points_issue_ids_idx" ON "points" USING gin ("issue_ids");