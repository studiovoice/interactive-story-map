import { ShieldCheckIcon } from "lucide-react"
import type { Metadata } from "next"
import { Suspense } from "react"
import { NotAllowed } from "@/components/auth/not-allowed"
import { ModerationQueue } from "@/components/moderation/moderation-queue"
import { PageContainer, PageHeader } from "@/components/page-header"
import { PageLoading } from "@/components/page-loading"
import { ReviewTabs } from "@/components/review-tabs"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { requireStaff } from "@/lib/auth/page"
import { can } from "@/lib/auth/permissions"
import { getModerationQueue } from "@/lib/queries"

export const metadata: Metadata = { title: "Reports" }

export default function ReportsPage() {
  return (
    <PageContainer>
      <PageHeader
        title="Reports"
        description="Points and stories people reported, and anything taken down. Severe first, then oldest. Severe reports take things down at once; others once 3 people report the same thing within a week."
      />
      <Suspense fallback={<PageLoading />}>
        <Reports />
      </Suspense>
    </PageContainer>
  )
}

async function Reports() {
  const viewer = await requireStaff("/admin/review/reports")
  if (!can(viewer.role, { report: ["moderate"] })) return <NotAllowed what="moderating reports" />
  const items = await getModerationQueue()
  return (
    <>
      <ReviewTabs role={viewer.role} current="reports" />
      {items.length ? (
        <ModerationQueue items={items} />
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ShieldCheckIcon />
            </EmptyMedia>
            <EmptyTitle>No reports</EmptyTitle>
            <EmptyDescription>Reported points and stories show up here, and anything taken down.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </>
  )
}
