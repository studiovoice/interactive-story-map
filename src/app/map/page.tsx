import type { Metadata } from "next"
import { Suspense } from "react"
import { PageLoading } from "@/components/page-loading"
import { ExploreMap } from "@/components/points/explore-map"
import { getMapPoints } from "@/lib/queries"

export const metadata: Metadata = { title: "Map" }

/** The explore map. `?point=<id>` opens that point (the points list links here). */
export default function MapPage({ searchParams }: PageProps<"/map">) {
  return (
    <Suspense fallback={<PageLoading className="h-[calc(100dvh-3.5rem)]" />}>
      <Explore searchParams={searchParams} />
    </Suspense>
  )
}

async function Explore({ searchParams }: Pick<PageProps<"/map">, "searchParams">) {
  const { point } = await searchParams
  const linkedId = typeof point === "string" ? point : undefined
  return <ExploreMap points={await getMapPoints(linkedId)} initialPointId={linkedId} />
}
