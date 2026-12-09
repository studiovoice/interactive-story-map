import { ClockIcon, InboxIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { NotAllowed } from "@/components/auth/not-allowed"
import { PageContainer, PageHeader } from "@/components/page-header"
import { PageLoading } from "@/components/page-loading"
import { ReviewTabs } from "@/components/review-tabs"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { requireStaff } from "@/lib/auth/page"
import { can } from "@/lib/auth/permissions"
import { getReviewQueue } from "@/lib/queries"
import { formatInstant } from "@/lib/time"

export const metadata: Metadata = { title: "Stories to review" }

export default function ReviewStoriesPage() {
  return (
    <PageContainer>
      <PageHeader
        title="Stories to review"
        description="Stories curators have submitted, oldest first. Open one to play it through, then publish it or send it back with a note."
      />
      <Suspense fallback={<PageLoading />}>
        <Queue />
      </Suspense>
    </PageContainer>
  )
}

async function Queue() {
  const viewer = await requireStaff("/admin/review/stories")
  if (!can(viewer.role, { story: ["review"] })) return <NotAllowed what="reviewing stories" />
  const queue = await getReviewQueue()
  const tabs = <ReviewTabs role={viewer.role} current="stories" />
  if (!queue.length) {
    return (
      <>
        {tabs}
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon />
            </EmptyMedia>
            <EmptyTitle>Nothing to review</EmptyTitle>
            <EmptyDescription>Stories show up here when a curator submits them.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </>
    )
  }
  return (
    <>
      {tabs}
      <ol className="flex flex-col gap-3">
        {queue.map((s) => (
          <li key={s.id}>
            <Card>
              <CardHeader>
                <CardTitle>{s.title}</CardTitle>
                <CardDescription>
                  {s.collectionTitle}
                  {s.summary && <span className="mt-1 line-clamp-2">{s.summary}</span>}
                </CardDescription>
                <CardAction>
                  <Button asChild size="sm">
                    <Link href={`/stories/${s.id}`}>Review</Link>
                  </Button>
                </CardAction>
              </CardHeader>
              <CardFooter className="flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <ClockIcon className="size-3.5" aria-hidden />
                  Submitted {s.submittedAt ? formatInstant(s.submittedAt) : "—"}
                  {s.submittedByName && <> by {s.submittedByName}</>}
                </span>
                <span>·</span>
                <span>
                  {s.chapterCount} {s.chapterCount === 1 ? "chapter" : "chapters"}, {s.pointCount}{" "}
                  {s.pointCount === 1 ? "point" : "points"}
                </span>
              </CardFooter>
            </Card>
          </li>
        ))}
      </ol>
    </>
  )
}
