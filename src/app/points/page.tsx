import { ArrowUpRightIcon, PlusIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { PageContainer, PageHeader } from "@/components/page-header"
import { PageLoading } from "@/components/page-loading"
import { PointsTable } from "@/components/points/points-table"
import { Button } from "@/components/ui/button"
import { requireStaff } from "@/lib/auth/page"
import { listStaff } from "@/lib/auth/staff"
import { staffLabels } from "@/lib/auth/staff-labels"
import { DEFAULT_PAGE_SIZE } from "@/lib/data/repository"
import { parsePoolParams, poolHref, poolPageOptions } from "@/lib/points/pool-filters"
import { getPointPage, getVocab } from "@/lib/queries"

export const metadata: Metadata = { title: "Pool" }

export default function PointsPage({ searchParams }: PageProps<"/points">) {
  return (
    <PageContainer>
      <PageHeader
        title="Pool"
        description="Accepted points to build stories from: a photo, video, audio clip or note at a place and time. Label them here; a point can be in any number of stories."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/browse">
                View public page <ArrowUpRightIcon />
              </Link>
            </Button>
            <Button asChild>
              <Link href="/points/new">
                <PlusIcon /> New point
              </Link>
            </Button>
          </>
        }
      />
      <Suspense fallback={<PageLoading />}>
        <Points searchParams={searchParams} />
      </Suspense>
    </PageContainer>
  )
}

async function Points({ searchParams }: Pick<PageProps<"/points">, "searchParams">) {
  const { filters, page } = parsePoolParams(await searchParams)
  const viewer = await requireStaff(poolHref(filters, page))
  const [{ rows, total }, staff, vocab] = await Promise.all([
    getPointPage(poolPageOptions(filters, page)),
    listStaff(),
    getVocab(),
  ])
  return (
    <PointsTable
      rows={rows}
      total={total}
      filters={filters}
      page={page}
      pageSize={DEFAULT_PAGE_SIZE}
      role={viewer.role}
      staff={Array.from(staffLabels(staff), ([id, name]) => ({ id, name }))}
      vocab={vocab}
    />
  )
}
