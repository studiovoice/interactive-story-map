import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { PageLoading } from "@/components/page-loading"
import { StoryPlayer } from "@/components/stories/story-player"
import { StoryReviewDecision } from "@/components/stories/story-review-decision"
import { getViewer } from "@/lib/auth/server"
import { toPublicStory } from "@/lib/points/public"
import { getStoryDetail, getStoryHistory } from "@/lib/queries"
import { canReviewStory } from "@/lib/stories/workflow"

export async function generateMetadata({ params }: PageProps<"/stories/[storyId]">): Promise<Metadata> {
  const story = await getStoryDetail((await params).storyId)
  return { title: story?.title ?? "Story not found" }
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
  if (!story) notFound()
  const at = typeof sp.at === "string" ? sp.at : undefined
  // Admins review a submitted story here, after playing it through.
  const reviewing = canReviewStory(await getViewer(), story)
  // The player doesn't need staff-only point and story fields, for anyone; keep them out of the page.
  return (
    <StoryPlayer
      key={story.updatedAt}
      story={toPublicStory(story)}
      startAtPointId={at}
      autoplay={sp.autoplay === "1"}
      banner={reviewing && <StoryReviewDecision storyId={story.id} history={await getStoryHistory(story.id)} />}
    />
  )
}
