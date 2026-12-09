ALTER TABLE "audit_log" DROP CONSTRAINT "audit_log_action_check";--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "screened_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "screened_by" text;--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "rejected_reason" text;--> statement-breakpoint
ALTER TABLE "points" ADD CONSTRAINT "points_screened_by_users_id_fk" FOREIGN KEY ("screened_by") REFERENCES "auth"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "points_status_created_idx" ON "points" USING btree ("status","created_at");--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_action_check" CHECK ("audit_log"."action" in ('story.submit', 'story.approve', 'story.request_changes', 'story.withdraw', 'story.delete', 'story.publish', 'point.accept', 'point.reject', 'point.restore', 'point.delete', 'user.invite', 'user.set_role', 'user.ban', 'user.unban', 'user.end_sessions'));