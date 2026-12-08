-- Hand-edited: existing points were all added by staff, so they go straight to the pool
-- (status = 'accepted'). The default only fills existing rows; new rows must say.
ALTER TABLE "points" ADD COLUMN "status" text DEFAULT 'accepted' NOT NULL;--> statement-breakpoint
ALTER TABLE "points" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "held_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "held_reason" text;--> statement-breakpoint
ALTER TABLE "stories" ADD COLUMN "held_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "stories" ADD COLUMN "held_reason" text;--> statement-breakpoint
ALTER TABLE "points" ADD CONSTRAINT "points_status_check" CHECK ("points"."status" in ('submitted', 'accepted', 'rejected'));
