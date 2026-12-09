import { BookOpenIcon, EyeIcon, PencilIcon, PlayIcon, PlusIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { CollectionActions, StoryRowMenu } from "@/components/collections/collection-actions"
import { NewStoryDialog } from "@/components/collections/collection-dialogs"
import { PageContainer, PageHeader } from "@/components/page-header"
import { PageLoading } from "@/components/page-loading"
import { StatusBadge } from "@/components/stories/story-status-badge"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { requireStaff } from "@/lib/auth/page"
import { getViewer } from "@/lib/auth/server"
import { getCollection, getStoriesByCollection } from "@/lib/queries"
import { canDeleteStory, canEditStory } from "@/lib/stories/workflow"
import { formatRange } from "@/lib/time"

export async function generateMetadata({ params }: PageProps<"/collections/[collectionId]">): Promise<Metadata> {
  if (!(await getViewer())) return { title: "Collection" }
  const c = await getCollection((await params).collectionId)
  return { title: c?.title ?? "Collection not found" }
}

export default function CollectionPage({ params }: PageProps<"/collections/[collectionId]">) {
  return (
    <PageContainer>
      <Suspense fallback={<PageLoading />}>
        <CollectionDetail params={params} />
      </Suspense>
    </PageContainer>
  )
}

async function CollectionDetail({ params }: Pick<PageProps<"/collections/[collectionId]">, "params">) {
  const { collectionId } = await params
  // Staff only; what each person may do to a story depends on its status (src/lib/stories/workflow.ts).
  const viewer = await requireStaff(`/collections/${collectionId}`)
  const [collection, stories] = await Promise.all([getCollection(collectionId), getStoriesByCollection(collectionId)])
  if (!collection) notFound()

  const newStory = (
    <NewStoryDialog
      collectionId={collection.id}
      trigger={
        <Button>
          <PlusIcon /> New story
        </Button>
      }
    />
  )

  return (
    <>
      <PageHeader
        eyebrow={
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href="/collections">Collections</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{collection.title}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
        title={collection.title}
        description={collection.description}
        actions={
          <>
            <CollectionActions
              collection={collection}
              storyCount={stories.length}
              // Deleting a collection deletes its stories, so it needs leave to delete each one.
              canDelete={stories.every((s) => canDeleteStory(viewer, s))}
            />
            {newStory}
          </>
        }
      />

      <h2 className="mb-3 text-sm font-medium text-muted-foreground">
        Stories <span className="tabular-nums">({stories.length})</span>
      </h2>

      {stories.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <BookOpenIcon />
            </EmptyMedia>
            <EmptyTitle>No stories yet</EmptyTitle>
            <EmptyDescription>
              A story is one event in this collection, like a march or a vigil. You arrange points into chapters, then
              play it back on the map.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{newStory}</EmptyContent>
        </Empty>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border">
          {stories.map((s) => {
            const range = formatRange(s.startsAt, s.endsAt)
            const editable = canEditStory(viewer, s)
            return (
              <li key={s.id} className="flex items-center gap-3 p-3 sm:gap-4 sm:p-4">
                <Button asChild size="icon-lg" className="shrink-0 rounded-full" aria-label={`Play ${s.title}`}>
                  <Link href={`/stories/${s.id}`}>
                    <PlayIcon className="fill-current" />
                  </Link>
                </Button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Link href={`/stories/${s.id}`} className="truncate font-medium hover:underline">
                      {s.title}
                    </Link>
                    <StatusBadge status={s.status} />
                  </div>
                  {s.summary && <p className="line-clamp-1 text-sm text-muted-foreground">{s.summary}</p>}
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {[
                      range,
                      `${s.chapterCount} ${s.chapterCount === 1 ? "chapter" : "chapters"}`,
                      `${s.pointCount} points`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex">
                  <Link href={`/stories/${s.id}/edit`}>
                    {editable ? <PencilIcon /> : <EyeIcon />} {editable ? "Edit" : "View"}
                  </Link>
                </Button>
                <StoryRowMenu story={s} editable={editable} canDelete={canDeleteStory(viewer, s)} />
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
