import { ReviewNavButton } from "@/components/app-header"
import { can } from "@/lib/auth/permissions"
import { getViewer } from "@/lib/auth/server"
import { getReviewCount, getSubmissionCount } from "@/lib/queries"

/**
 * The header's "Review" link, for those who screen submissions or review stories; nothing for anyone
 * else. Its count is everything waiting for them, and it opens the queue that has something in it
 * (submissions first: they're blocked until screened).
 */
export async function ReviewNav() {
  const viewer = await getViewer()
  const screens = !!viewer && can(viewer.role, { point: ["screen"] })
  const reviews = !!viewer && can(viewer.role, { story: ["review"] })
  if (!screens && !reviews) return null
  const [submissions, stories] = await Promise.all([screens ? getSubmissionCount() : 0, reviews ? getReviewCount() : 0])
  const href = screens && (submissions > 0 || !reviews) ? "/admin/review/submissions" : "/admin/review/stories"
  return <ReviewNavButton href={href} count={submissions + stories} />
}
