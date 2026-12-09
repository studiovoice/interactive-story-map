import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { PageLoading } from "@/components/page-loading"
import { StoryPlayer } from "@/components/stories/story-player"
import { StoryReviewDecision } from "@/components/stories/story-review-decision"
import { getViewer } from "@/lib/auth/server"
import { toPublicStory } from "@/lib/points/public"
import { EyeOffIcon } from "lucide-react"
import Link from "next/link"
import { PageContainer } from "@/components/page-header"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { can } from "@/lib/auth/permissions"
import { getStoryDetail, getStoryHistory, isStoryHeld } from "@/lib/queries"
import { canReviewStory } from "@/lib/stories/workflow"

export async function generateMetadata({ params }: PageProps<"/stories/[storyId]">): Promise<Metadata> {
  const { storyId } = await params
  const story = await getStoryDetail(storyId)
  if (story) return { title: story.title }
  return { title: (await isStoryHeld(storyId)) ? "Story under review" : "Story not found" }
}

/** Playback. `?at=<pointId>` starts at a point; `&autoplay=1` starts playing. */
export default function StoryPage(props: PageProps<"/stories/[storyId]">) {
  return (
    <Suspense fallback={<PageLoading className="h-[calc(100dvh-3.5rem)]" />}>
      <Story {...props} />
    </Suspense>
  )
}

async function Story({ params, searchParams }: PageProps<"/stories/[storyId]">) {
  const [{ storyId }, sp] = await Promise.all([params, searchParams])
  const story = await getStoryDetail(storyId)
  if (!story) {
    // Taken down for moderation: it was public, so say so rather than "not found".
    if (await isStoryHeld(storyId)) return <UnderReview />
    notFound()
  }
  const at = typeof sp.at === "string" ? sp.at : undefined
  const viewer = await getViewer()
  // Admins review a submitted story here, after playing it through.
  const reviewing = canReviewStory(viewer, story)
  // The player doesn't need staff-only point and story fields, for anyone; keep them out of the page.
  return (
    <StoryPlayer
      key={story.updatedAt}
      story={toPublicStory(story)}
      startAtPointId={at}
      autoplay={sp.autoplay === "1"}
      held={!!story.heldAt}
      banner={
        <>
          {story.heldAt && (
            <HeldBanner reason={story.heldReason} moderates={!!viewer && can(viewer.role, { report: ["moderate"] })} />
          )}
          {reviewing && <StoryReviewDecision storyId={story.id} history={await getStoryHistory(story.id)} />}
        </>
      }
    />
  )
}

function UnderReview() {
  return (
    <PageContainer>
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <EyeOffIcon />
          </EmptyMedia>
          <EmptyTitle>This story is under review</EmptyTitle>
          <EmptyDescription>
            Someone reported it, so it&apos;s offline while the VOICE team takes a look. Please check back later.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    </PageContainer>
  )
}

/** For staff: the public can't see this story right now. */
function HeldBanner({ reason, moderates }: { reason: string | null | undefined; moderates: boolean }) {
  return (
    <section
      aria-label="Taken down"
      className="mx-3 mt-3 flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm sm:mx-4"
    >
      <EyeOffIcon className="size-4 shrink-0 text-destructive" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="font-medium">Taken down: the public can&apos;t see this story.</span>{" "}
        <span className="text-muted-foreground">{reason}</span>
      </span>
      {moderates && (
        <Link href="/admin/review/reports" className="text-sm font-medium underline underline-offset-2">
          Open reports
        </Link>
      )}
    </section>
  )
}
