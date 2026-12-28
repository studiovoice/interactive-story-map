import type { Metadata } from "next"
import { Suspense } from "react"
import { PageContainer, PageHeader } from "@/components/page-header"
import { PageLoading } from "@/components/page-loading"
import { NoStories, StoryPreview } from "@/components/stories/story-preview"
import type { PublishedStory } from "@/lib/domain/schema"
import { getPublishedStories } from "@/lib/queries"

export const metadata: Metadata = { title: "Stories" }

/** Every published story, under its collection. Public, and the same for staff: their drafts are in /collections. */
export default function StoriesPage() {
  return (
    <PageContainer className="max-w-7xl">
      <PageHeader title="Stories" description="Follow what happened, place by place, on the map." />
      <Suspense fallback={<PageLoading />}>
        <StoriesByCollection />
      </Suspense>
    </PageContainer>
  )
}

async function StoriesByCollection() {
  const stories = await getPublishedStories()
  if (!stories.length) return <NoStories />
  return (
    <div className="flex flex-col gap-12">
      {groupByCollection(stories).map(({ id, title, stories }) => (
        <section key={id} aria-labelledby={`collection-${id}`}>
          <h2 id={`collection-${id}`} className="mb-4 border-b pb-3 text-lg font-semibold tracking-tight">
            {title}
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {stories.map((story) => (
              <li key={story.id}>
                <StoryPreview story={story} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

type Group = { id: string; title: string; stories: PublishedStory[] }

/** Keeps the stories' order (latest first), so the collection with the latest story comes first. */
function groupByCollection(stories: PublishedStory[]): Group[] {
  const groups = new Map<string, Group>()
  for (const story of stories) {
    const group = groups.get(story.collectionId)
    if (group) group.stories.push(story)
    else groups.set(story.collectionId, { id: story.collectionId, title: story.collectionTitle, stories: [story] })
  }
  return [...groups.values()]
}
