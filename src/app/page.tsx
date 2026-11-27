import { Suspense } from "react"
import { PageLoading } from "@/components/page-loading"
import { ExploreMap } from "@/components/points/explore-map"
import { getMapPoints } from "@/lib/queries"

/** The explore map. `?point=<id>` opens that point (the points list links here). */
export default function ExplorePage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<PageLoading className="h-[calc(100dvh-3.5rem)]" />}>
      <Explore searchParams={searchParams} />
    </Suspense>
  )
}

async function Explore({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const [points, { point }] = await Promise.all([getMapPoints(), searchParams])
  return <ExploreMap points={points} initialPointId={typeof point === "string" ? point : undefined} />
}
