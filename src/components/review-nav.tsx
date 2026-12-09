import { ReviewNavButton } from "@/components/app-header"
import { can } from "@/lib/auth/permissions"
import { getViewer } from "@/lib/auth/server"
import { getReviewCount } from "@/lib/queries"

/** The header's "Review" link, for those who review stories; nothing for anyone else. */
export async function ReviewNav() {
  const viewer = await getViewer()
  if (!viewer || !can(viewer.role, { story: ["review"] })) return null
  return <ReviewNavButton count={await getReviewCount()} />
}
