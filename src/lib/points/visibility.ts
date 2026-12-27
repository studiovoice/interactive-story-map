/**
 * Why the public can't see a point, for staff. The rule itself is in the store (`visiblePoints`):
 * a point is public when it's accepted, not held, and in a published story that isn't held. This
 * only explains its answer. Pure: browser and server.
 */
import type { Point, PointUsage } from "@/lib/domain/schema"

/** The point's own state comes first: until it's accepted, which stories it's in doesn't matter. */
export function hiddenReason(
  point: Pick<Point, "status" | "processingStatus" | "heldAt">,
  usage: Pick<PointUsage, "storyStatus">[],
): string {
  if (point.status === "rejected") return "It was rejected."
  if (point.heldAt) return "It was taken down for moderation."
  // Admins see public submissions before they're accepted.
  if (point.status === "submitted") {
    if (point.processingStatus === "processing") return "It's a new submission, and its file is still being processed."
    if (point.processingStatus === "failed") return "It's a new submission, but its file couldn't be processed."
    return "It's a new submission waiting for review."
  }
  if (!usage.length) return "It isn't in a story yet."
  if (usage.some((u) => u.storyStatus === "published")) {
    // In a published story and still not public: that story is held.
    return "Its story was taken down for moderation."
  }
  if (usage.length > 1) return "None of its stories are published yet."
  return usage[0].storyStatus === "in_review" ? "Its story is waiting for review." : "Its story is still a draft."
}

/**
 * Whether a point can be reported or taken down: only once it's accepted. A submission waiting for
 * review is accepted or rejected there instead, and a rejected one is already gone. The public gets
 * points without a status, and only accepted ones.
 */
export const canBeModerated = (point: Pick<Point, "status">) => !point.status || point.status === "accepted"
