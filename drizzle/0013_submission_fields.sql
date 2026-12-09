CREATE TABLE "request_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"count" integer NOT NULL,
	"reset_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "text_type" text DEFAULT 'description' NOT NULL;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "language" text;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "sourcing_type" text;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "source_url" text;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "processing_status" text DEFAULT 'ready' NOT NULL;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "terms_version" text;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "terms_agreed_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "submitter_hash" text;--> statement-breakpoint
CREATE INDEX "request_limits_reset_at_idx" ON "request_limits" USING btree ("reset_at");--> statement-breakpoint
ALTER TABLE "points" ADD CONSTRAINT "points_text_type_check" CHECK ("points"."text_type" in ('description', 'testimony', 'quote'));--> statement-breakpoint
ALTER TABLE "points" ADD CONSTRAINT "points_sourcing_type_check" CHECK ("points"."sourcing_type" in ('own', 'acquaintance', 'online'));--> statement-breakpoint
ALTER TABLE "points" ADD CONSTRAINT "points_processing_status_check" CHECK ("points"."processing_status" in ('processing', 'ready', 'failed'));