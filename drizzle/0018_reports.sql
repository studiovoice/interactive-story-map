CREATE TABLE "reports" (
	"id" text PRIMARY KEY NOT NULL,
	"point_id" text,
	"story_id" text,
	"media_id" text,
	"reason" text NOT NULL,
	"severe" boolean NOT NULL,
	"justification" text NOT NULL,
	"reporter_key" text NOT NULL,
	"ip_hash" text,
	"spam" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"closed_at" timestamp (3) with time zone,
	"closed_by" text,
	CONSTRAINT "reports_target_check" CHECK (num_nonnulls("reports"."point_id", "reports"."story_id") = 1),
	CONSTRAINT "reports_reason_check" CHECK ("reports"."reason" in ('personal-info', 'puts-at-risk', 'sexual-or-minor', 'threats', 'harassment', 'graphic', 'misleading', 'rights', 'spam', 'other')),
	CONSTRAINT "reports_status_check" CHECK ("reports"."status" in ('open', 'kept', 'upheld'))
);
--> statement-breakpoint
ALTER TABLE "audit_log" DROP CONSTRAINT "audit_log_action_check";--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_point_id_points_id_fk" FOREIGN KEY ("point_id") REFERENCES "public"."points"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."stories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "auth"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "reports_point_reporter_idx" ON "reports" USING btree ("point_id","reporter_key");--> statement-breakpoint
CREATE UNIQUE INDEX "reports_story_reporter_idx" ON "reports" USING btree ("story_id","reporter_key");--> statement-breakpoint
CREATE INDEX "reports_status_created_idx" ON "reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "reports_created_at_idx" ON "reports" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_action_check" CHECK ("audit_log"."action" in ('story.submit', 'story.approve', 'story.request_changes', 'story.withdraw', 'story.delete', 'story.publish', 'point.accept', 'point.reject', 'point.restore', 'point.delete', 'point.hold', 'point.release', 'point.remove', 'story.hold', 'story.release', 'story.remove', 'user.invite', 'user.set_role', 'user.ban', 'user.unban', 'user.end_sessions'));