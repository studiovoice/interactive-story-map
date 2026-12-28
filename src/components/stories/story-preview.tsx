import { PlayIcon, RouteIcon } from "lucide-react"
import Link from "next/link"
import { PointMedia } from "@/components/points/point-media"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import type { PublishedStory } from "@/lib/domain/schema"
import { placeLine } from "@/lib/points/place-label"
import { formatRange } from "@/lib/time"

/** A published story as a card that opens its playback. `showCollection` where they aren't grouped by it. */
export function StoryPreview({ story, showCollection = false }: { story: PublishedStory; showCollection?: boolean }) {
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
            {showCollection && <span className="truncate text-muted-foreground">{story.collectionTitle}</span>}
            <span aria-hidden className="ml-auto flex shrink-0 items-center gap-1.5 font-medium group-hover:underline">
              <PlayIcon className="size-3.5" /> Watch story
            </span>
          </div>
        </div>
      </div>
    </article>
  )
}

/** Instead of the cards while nothing is published. */
export function NoStories() {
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
