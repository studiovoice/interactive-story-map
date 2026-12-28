import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { PageContainer, PageHeader } from "@/components/page-header"
import { PageLoading } from "@/components/page-loading"
import { PointBrowser } from "@/components/points/point-browser"
import { MapIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { parseBrowseParams, toPageOptions } from "@/lib/points/browse-filters"
import { toPublicPoint } from "@/lib/points/public"
import { getPointPage, getStoryList, getTags } from "@/lib/queries"

export const metadata: Metadata = { title: "Browse points" }

/** Cards fill rows of 2, 3 or 4. */
const PAGE_SIZE = 24

/**
 * The public points list: every point on the map as cards, filtered from the URL (see
 * lib/points/browse-filters.ts). Public, like the map; staff get the same list (their own table
 * is /points). Nothing internal is shown: points go through `toPublicPoint`.
 */
export default function BrowsePage({ searchParams }: PageProps<"/browse">) {
  return (
    <PageContainer className="max-w-7xl">
      <PageHeader
        title="Browse points"
        description="Photos, videos, audio and notes from the map, as a list. Filter them, then open one on the map."
        actions={
          <Button asChild variant="outline">
            <Link href="/map">
              <MapIcon /> Back to the map
            </Link>
          </Button>
        }
      />
      <Suspense fallback={<PageLoading />}>
        <Browse searchParams={searchParams} />
      </Suspense>
    </PageContainer>
  )
}

async function Browse({ searchParams }: Pick<PageProps<"/browse">, "searchParams">) {
  const { filters, page } = parseBrowseParams(await searchParams)
  const [{ rows, total }, tags, stories] = await Promise.all([
    getPointPage(toPageOptions(filters, page, PAGE_SIZE)),
    getTags(),
    getStoryList(),
  ])
  return (
    <PointBrowser
      rows={rows.map((r) => ({ ...toPublicPoint(r), storyCount: r.storyCount, isPublic: r.isPublic }))}
      total={total}
      filters={filters}
      page={page}
      pageSize={PAGE_SIZE}
      tags={tags}
      stories={stories}
    />
  )
}
