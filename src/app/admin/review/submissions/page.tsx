import type { Metadata } from "next"
import { Suspense } from "react"
import { NotAllowed } from "@/components/auth/not-allowed"
import { PageContainer, PageHeader } from "@/components/page-header"
import { PageLoading } from "@/components/page-loading"
import { ReviewTabs } from "@/components/review-tabs"
import { ProcessingNotice } from "@/components/screening/processing-notice"
import { SubmissionQueue, type SubmissionTab } from "@/components/screening/submission-queue"
import { requireStaff } from "@/lib/auth/page"
import { can } from "@/lib/auth/permissions"
import { listStaff } from "@/lib/auth/staff"
import { staffLabels } from "@/lib/auth/staff-labels"
import { getSubmissionProcessing, getSubmissions, SUBMISSIONS_PAGE_SIZE } from "@/lib/queries"

export const metadata: Metadata = { title: "Submissions to screen" }

export default function SubmissionsPage({ searchParams }: PageProps<"/admin/review/submissions">) {
  return (
    <PageContainer>
      <PageHeader
        title="Submissions to screen"
        description="Public submissions, oldest first. Check each is safe and usable: accept it into the pool for curators, reject it with a reason (deleted after 30 days), or delete spam now."
      />
      <Suspense fallback={<PageLoading />}>
        <Submissions searchParams={searchParams} />
      </Suspense>
    </PageContainer>
  )
}

async function Submissions({ searchParams }: Pick<PageProps<"/admin/review/submissions">, "searchParams">) {
  const viewer = await requireStaff("/admin/review/submissions")
  if (!can(viewer.role, { point: ["screen"] })) return <NotAllowed what="screening submissions" />
  const params = await searchParams
  const tab: SubmissionTab = params.tab === "rejected" ? "rejected" : "waiting"
  const page = Math.max(1, Number(params.page) || 1)
  const [{ rows, total }, staff, processing] = await Promise.all([
    getSubmissions(tab, page),
    listStaff(),
    getSubmissionProcessing(),
  ])
  const names = Object.fromEntries(staffLabels(staff))
  return (
    <>
      <ReviewTabs role={viewer.role} current="submissions" />
      <SubmissionQueue
        // A fresh queue (and selection) per tab and page.
        key={`${tab}-${page}`}
        tab={tab}
        rows={rows}
        total={total}
        page={page}
        pageSize={SUBMISSIONS_PAGE_SIZE}
        names={names}
        notice={tab === "waiting" && <ProcessingNotice {...processing} />}
      />
    </>
  )
}
