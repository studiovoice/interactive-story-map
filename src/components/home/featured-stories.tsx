import { ArrowUpRightIcon, PlayIcon, RouteIcon } from "lucide-react"
import Link from "next/link"
import { Suspense } from "react"
import { Eyebrow, HomeContainer, SectionHeading } from "@/components/home/section"
import { PointMedia } from "@/components/points/point-media"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import type { FeaturedStory } from "@/lib/domain/schema"
import { placeLine } from "@/lib/points/place-label"
import { getFeaturedStories } from "@/lib/queries"
import { formatRange } from "@/lib/time"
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
            href="/browse"
            className="inline-flex min-h-11 items-center gap-2 text-sm font-medium underline-offset-4 hover:underline"
          >
            Browse the whole archive <ArrowUpRightIcon className="size-4" aria-hidden />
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
  const stories = await getFeaturedStories(MAX_STORIES)
  if (!stories.length) return <NoStories />
  return (
    <ul className={grid(stories.length)}>
      {stories.map((story) => (
        <li key={story.id}>
          <StoryCard story={story} />
        </li>
      ))}
    </ul>
  )
}

function StoryCard({ story }: { story: FeaturedStory }) {
  const where = placeLine(story.cover)
  const when = formatRange(story.startsAt, story.endsAt)
  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-xl border bg-card transition-colors focus-within:ring-[3px] focus-within:ring-ring/50 hover:border-foreground/30">
      <PointMedia
        point={story.cover}
        badge={false}
        className="aspect-[1.72] w-full grayscale transition duration-300 group-focus-within:grayscale-0 group-hover:grayscale-0"
      />
      <div className="flex flex-1 flex-col p-5">
        {(where || when) && (
          <p className="mb-2 text-xs text-muted-foreground">{[where, when].filter(Boolean).join(" · ")}</p>
        )}
        <h3 className="text-xl leading-tight font-semibold tracking-tight text-balance">
          {/* The link covers the whole card. */}
          <Link href={`/stories/${story.id}`} className="outline-none after:absolute after:inset-0">
            {story.title}
          </Link>
        </h3>
        {story.summary && (
          <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted-foreground">{story.summary}</p>
        )}
        <div className="mt-auto pt-5">
          <div className="flex items-center justify-between gap-3 border-t pt-4 text-sm">
            <span className="truncate text-muted-foreground">{story.collectionTitle}</span>
            <span aria-hidden className="flex shrink-0 items-center gap-1.5 font-medium group-hover:underline">
              <PlayIcon className="size-3.5" /> Watch story
            </span>
          </div>
        </div>
      </div>
    </article>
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

function NoStories() {
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <RouteIcon />
        </EmptyMedia>
        <EmptyTitle>No stories yet</EmptyTitle>
        <EmptyDescription>
          The first ones are being put together. You can help by sharing what you saw.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild variant="outline">
          <Link href="/submit">Share something</Link>
        </Button>
      </EmptyContent>
    </Empty>
  )
}
