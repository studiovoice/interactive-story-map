CREATE TABLE "jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"run_after" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"lease_token" text,
	"lease_until" timestamp (3) with time zone,
	"last_error" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jobs_kind_check" CHECK ("jobs"."kind" in ('media.process')),
	CONSTRAINT "jobs_status_check" CHECK ("jobs"."status" in ('queued', 'running', 'done', 'failed'))
);
--> statement-breakpoint
CREATE INDEX "jobs_claim_idx" ON "jobs" USING btree ("kind","status","run_after");--> statement-breakpoint
CREATE INDEX "jobs_point_idx" ON "jobs" USING btree (("payload" ->> 'pointId'));--> statement-breakpoint
-- Files uploaded before processing existed: queue each one, so their hidden data is removed too.
INSERT INTO "jobs" ("id", "kind", "payload")
SELECT 'job_' || substr(md5(random()::text || p."id" || (f.elem ->> 'id')), 1, 12), 'media.process',
  jsonb_build_object('pointId', p."id", 'mediaId', f.elem ->> 'id')
FROM "points" p, jsonb_array_elements(p."media") AS f(elem)
WHERE f.elem ->> 'source' = 'storage' AND f.elem ->> 'storageKey' LIKE 'points/%';
