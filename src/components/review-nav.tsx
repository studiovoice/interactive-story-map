import { ReviewMenuItem, ReviewNavButton } from "@/components/app-header"
import { can } from "@/lib/auth/permissions"
import { getViewer } from "@/lib/auth/server"
import { getModerationCount, getReviewCount, getSubmissionCount } from "@/lib/queries"

/**
 * The header's "Review" link, for those who screen submissions or review stories; nothing for anyone
 * else. Its count is everything waiting for them, and it opens the queue that has something in it.
 * `menu`: as an item of the phone menu.
 */
export async function ReviewNav({ menu = false }: { menu?: boolean }) {
  const viewer = await getViewer()
  const screens = !!viewer && can(viewer.role, { point: ["screen"] })
  const reviews = !!viewer && can(viewer.role, { story: ["review"] })
  const moderates = !!viewer && can(viewer.role, { report: ["moderate"] })
  if (!screens && !reviews && !moderates) return null
  const [submissions, stories, reports] = await Promise.all([
    screens ? getSubmissionCount() : 0,
    reviews ? getReviewCount() : 0,
    moderates ? getModerationCount() : 0,
  ])
  // Reports first (something may be up that puts someone at risk), then submissions (blocked until screened).
  const href =
    reports > 0
      ? "/admin/review/reports"
      : screens && (submissions > 0 || !reviews)
        ? "/admin/review/submissions"
        : reviews
          ? "/admin/review/stories"
          : "/admin/review/reports"
  const ReviewLink = menu ? ReviewMenuItem : ReviewNavButton
  return <ReviewLink href={href} count={submissions + stories + reports} />
}
