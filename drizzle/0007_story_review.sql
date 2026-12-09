ALTER TABLE "stories" DROP CONSTRAINT "stories_status_check";--> statement-breakpoint
ALTER TABLE "stories" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "stories" ADD COLUMN "submitted_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "stories" ADD COLUMN "submitted_by" text;--> statement-breakpoint
ALTER TABLE "stories" ADD COLUMN "reviewed_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "stories" ADD COLUMN "reviewed_by" text;--> statement-breakpoint
ALTER TABLE "stories" ADD COLUMN "review_note" text;--> statement-breakpoint
ALTER TABLE "stories" ADD CONSTRAINT "stories_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stories" ADD CONSTRAINT "stories_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "auth"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stories" ADD CONSTRAINT "stories_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "auth"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stories_status_submitted_at_idx" ON "stories" USING btree ("status","submitted_at");--> statement-breakpoint
ALTER TABLE "stories" ADD CONSTRAINT "stories_status_check" CHECK ("stories"."status" in ('draft', 'in_review', 'published'));