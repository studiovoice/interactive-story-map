import { ArrowUpRightIcon } from "lucide-react"
import Link from "next/link"
import { Suspense } from "react"
import { Eyebrow, HomeContainer, SectionHeading } from "@/components/home/section"
import { NoStories, StoryPreview } from "@/components/stories/story-preview"
import { Skeleton } from "@/components/ui/skeleton"
import { getPublishedStories } from "@/lib/queries"
import { cn } from "@/lib/utils"

/** One row on a wide screen. */
const MAX_STORIES = 4

/** The latest published stories, as cards that open their playback. */
export function FeaturedStories() {
  return (
    <section className="py-14 sm:py-20">
      <HomeContainer>
        <Eyebrow>The archive</Eyebrow>
        <div className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div>
            <SectionHeading>Featured stories</SectionHeading>
            <p className="mt-3 text-muted-foreground">Follow the paths that people made through public space.</p>
          </div>
          <Link
            href="/stories"
            className="inline-flex min-h-11 items-center gap-2 text-sm font-medium underline-offset-4 hover:underline"
          >
            See all stories <ArrowUpRightIcon className="size-4" aria-hidden />
          </Link>
        </div>
        <Suspense fallback={<LoadingCards />}>
          <StoryCards />
        </Suspense>
      </HomeContainer>
    </section>
  )
}

const grid = (cards: number) => cn("grid gap-4 sm:grid-cols-2", cards > 3 ? "lg:grid-cols-4" : "lg:grid-cols-3")

async function StoryCards() {
  const stories = await getPublishedStories(MAX_STORIES)
  if (!stories.length) return <NoStories />
  return (
    <ul className={grid(stories.length)}>
      {stories.map((story) => (
        <li key={story.id}>
          <StoryPreview story={story} showCollection />
        </li>
      ))}
    </ul>
  )
}

function LoadingCards() {
  return (
    <div role="status" aria-label="Loading stories" className={grid(MAX_STORIES)}>
      {Array.from({ length: MAX_STORIES }, (_, i) => (
        <Skeleton key={i} className="h-96 rounded-xl" />
      ))}
    </div>
  )
}
