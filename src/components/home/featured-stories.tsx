import { ArrowUpRightIcon } from "lucide-react"
import Link from "next/link"
import { Suspense } from "react"
import { FeaturedStoriesDialog, type FeaturedChoice } from "@/components/home/featured-stories-dialog"
import { Eyebrow, HomeContainer, SectionHeading } from "@/components/home/section"
import { NoStories, StoryPreview } from "@/components/stories/story-preview"
import { Skeleton } from "@/components/ui/skeleton"
import { can } from "@/lib/auth/permissions"
import { getViewer } from "@/lib/auth/server"
import { MAX_FEATURED_STORIES } from "@/lib/domain/schema"
import { getFeaturedPicks, getHomeStories, getPublishedStories } from "@/lib/queries"
import { cn } from "@/lib/utils"

/** The stories admins picked, then the latest ones, as cards that open their playback. */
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
          {/* The edit button loads in on the outer side of the link, so the link stays put. */}
          <div className="flex items-center gap-6 md:flex-row-reverse">
            <Link
              href="/stories"
              className="inline-flex min-h-11 items-center gap-2 text-sm font-medium underline-offset-4 hover:underline"
            >
              See all stories <ArrowUpRightIcon className="size-4" aria-hidden />
            </Link>
            <Suspense fallback={null}>
              <EditFeatured />
            </Suspense>
          </div>
        </div>
        <Suspense fallback={<LoadingCards />}>
          <StoryCards />
        </Suspense>
      </HomeContainer>
    </section>
  )
}

/** Admins only; nothing for anyone else. */
async function EditFeatured() {
  const viewer = await getViewer()
  if (!can(viewer?.role, { story: ["feature"] })) return null
  const [picks, published] = await Promise.all([getFeaturedPicks(), getPublishedStories()])
  // Only what the dialog shows: the rest of a story (its cover) needn't reach the browser.
  const toChoice = ({ id, title, collectionTitle }: FeaturedChoice) => ({ id, title, collectionTitle })
  return <FeaturedStoriesDialog picks={picks.map(toChoice)} choices={published.map(toChoice)} />
}

const grid = (cards: number) => cn("grid gap-4 sm:grid-cols-2", cards > 3 ? "lg:grid-cols-4" : "lg:grid-cols-3")

async function StoryCards() {
  const stories = await getHomeStories()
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
    <div role="status" aria-label="Loading stories" className={grid(MAX_FEATURED_STORIES)}>
      {Array.from({ length: MAX_FEATURED_STORIES }, (_, i) => (
        <Skeleton key={i} className="h-96 rounded-xl" />
      ))}
    </div>
  )
}
