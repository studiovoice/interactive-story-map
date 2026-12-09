ALTER TABLE "jobs" DROP CONSTRAINT "jobs_kind_check";--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "neighbourhood" text;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "city" text;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "region" text;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "country" text;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "country_code" text;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "place_geocoded_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_kind_check" CHECK ("jobs"."kind" in ('media.process', 'point.geocode'));--> statement-breakpoint
-- Points from before: queue a lookup for each, worked through a few at a time (lib/jobs/app-jobs.ts).
INSERT INTO "jobs" ("id", "kind", "payload")
SELECT 'job_' || substr(md5(random()::text || p."id"), 1, 12), 'point.geocode', jsonb_build_object('pointId', p."id")
FROM "points" p;
