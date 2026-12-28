"use client"

import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MapPinIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { deletePoint } from "@/lib/actions"
import { can, type Role } from "@/lib/auth/permissions"
import { missingLabels, pointUsageFilters, type MissingLabel, type PointUsageFilter } from "@/lib/data/repository"
import { pointTypes, type Point, type PointListRow, type PointType } from "@/lib/domain/schema"
import { formatCaptured } from "@/lib/time"
import { mediaSummary } from "@/lib/points/media"
import {
  isFiltered,
  labelGaps,
  missingLabelText,
  poolHref,
  type PoolFilters,
  type PoolSource,
} from "@/lib/points/pool-filters"
import { addedByLabel } from "@/lib/points/public"
import { cn } from "@/lib/utils"
import type { Vocab } from "./label-fields"
import { PointMedia } from "./point-media"
import { useUrlQuery } from "./use-url-query"
import { placeLine } from "@/lib/points/place-label"

const fmt = new Intl.NumberFormat("en-US")

/** The "Added by" filter: everyone, public submissions, the guestbook, staff, or one staff member (`user:<id>`). */
function addedByValue({ from, by }: PoolFilters) {
  return by ? `user:${by}` : (from ?? "all")
}

const ALL = "all"
const usageText: Record<PointUsageFilter, string> = { unused: "Not in a story yet", "in-draft": "In a draft story" }
const typeText: Record<PointType, string> = {
  image: "Photos",
  video: "Videos",
  audio: "Audio",
  document: "Documents",
  note: "Notes (no file)",
}
const gapText = { issues: "issue", time: "time", "space-type": "space type" } as const

/**
 * The pool: one page of accepted points, paged and filtered on the server from the URL (see
 * `pool-filters.ts`). Typing in the search updates the URL after a short pause; the current rows
 * stay, dimmed, until the new page arrives. Row actions depend on `role` (the server checks them again).
 */
export function PointsTable({
  rows,
  total,
  filters,
  page,
  pageSize,
  role,
  staff,
  vocab,
}: {
  rows: PointListRow[]
  total: number
  filters: PoolFilters
  page: number
  pageSize: number
  role: Role
  /** Staff accounts, to show who added each point. `name` includes the email if two people share a name. */
  staff: { id: string; name: string }[]
  /** Issues and space types, for the filters and the labels column. */
  vocab: Vocab
}) {
  const { q } = filters
  const staffName = new Map(staff.map((m) => [m.id, m.name]))
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const issueLabel = new Map(vocab.issues.map((i) => [i.id, i.label]))
  const [query, setQuery] = useUrlQuery(q, (next) =>
    startTransition(() => router.replace(poolHref({ ...filters, q: next }, 1), { scroll: false })),
  )

  /** Change some filters (`undefined` clears one) and go back to the first page. */
  function filterBy(patch: Partial<PoolFilters>) {
    startTransition(() => router.replace(poolHref({ ...filters, q: query, ...patch }, 1), { scroll: false }))
  }
  const fromSelect = (v: string) => (v === ALL ? undefined : v)

  function filterAddedBy(value: string) {
    if (value.startsWith("user:")) filterBy({ by: value.slice(5), from: undefined })
    else filterBy({ by: undefined, from: value === "all" ? undefined : (value as PoolSource) })
  }

  const filtered = isFiltered(filters) || !!query.trim()
  if (!total && !filtered) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MapPinIcon />
          </EmptyMedia>
          <EmptyTitle>The pool is empty</EmptyTitle>
          <EmptyDescription>
            Points are uploads (photos, videos, audio or a note) at a place and time. Accepted ones land here.
          </EmptyDescription>
        </EmptyHeader>
        {can(role, { point: ["create"] }) && (
          <EmptyContent>
            <Button asChild>
              <Link href="/points/new">
                <PlusIcon /> New point
              </Link>
            </Button>
          </EmptyContent>
        )}
      </Empty>
    )
  }

  const pages = Math.max(1, Math.ceil(total / pageSize))
  const from = (page - 1) * pageSize

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-sm">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 z-[1] size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search title, place or tag"
            className="pl-8"
            aria-label="Search points"
          />
        </div>
        <Select value={addedByValue(filters)} onValueChange={filterAddedBy}>
          <SelectTrigger className="w-48" aria-label="Added by">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Added by anyone</SelectItem>
            <SelectItem value="public">Public submissions</SelectItem>
            <SelectItem value="guestbook">Guestbook</SelectItem>
            <SelectItem value="staff">Staff</SelectItem>
            {staff.length > 0 && <SelectSeparator />}
            {staff.map((m) => (
              <SelectItem key={m.id} value={`user:${m.id}`}>
                {m.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={filters.missing ?? ALL}
          onValueChange={(v) => filterBy({ missing: fromSelect(v) as MissingLabel | undefined })}
        >
          <SelectTrigger className="w-56" aria-label="Labels">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Labelled or not</SelectItem>
            {missingLabels.map((m) => (
              <SelectItem key={m} value={m}>
                {missingLabelText[m]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={filters.use ?? ALL}
          onValueChange={(v) => filterBy({ use: fromSelect(v) as PointUsageFilter | undefined })}
        >
          <SelectTrigger className="w-44" aria-label="Story use">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>In stories or not</SelectItem>
            {pointUsageFilters.map((u) => (
              <SelectItem key={u} value={u}>
                {usageText[u]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filters.issue ?? ALL} onValueChange={(v) => filterBy({ issue: fromSelect(v) })}>
          <SelectTrigger className="w-44" aria-label="Issue">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Any issue</SelectItem>
            {vocab.issues.map((i) => (
              <SelectItem key={i.id} value={i.id}>
                {i.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filters.space ?? ALL} onValueChange={(v) => filterBy({ space: fromSelect(v) })}>
          <SelectTrigger className="w-44" aria-label="Space type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Any space type</SelectItem>
            {vocab.spaceTypes.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={filters.type ?? ALL}
          onValueChange={(v) => filterBy({ type: fromSelect(v) as PointType | undefined })}
        >
          <SelectTrigger className="w-40" aria-label="Type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Any type</SelectItem>
            {pointTypes.map((t) => (
              <SelectItem key={t} value={t}>
                {typeText[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {isFiltered(filters) && (
          <Button variant="ghost" size="sm" onClick={() => startTransition(() => router.replace("/points"))}>
            Clear filters
          </Button>
        )}
      </div>
      <div
        className={cn("overflow-hidden rounded-xl border transition-opacity", pending && "opacity-60")}
        aria-busy={pending}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16" />
              <TableHead>Point</TableHead>
              <TableHead className="hidden md:table-cell">Captured</TableHead>
              <TableHead className="hidden lg:table-cell">Labels</TableHead>
              <TableHead className="hidden sm:table-cell">Stories</TableHead>
              <TableHead className="hidden xl:table-cell">Added by</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((p) => {
              const storyCount = p.storyCount
              const gaps = labelGaps(p)
              const canEdit = can(role, { point: ["edit"] }) || can(role, { point: ["edit-metadata"] })
              return (
                <TableRow key={p.id}>
                  <TableCell>
                    <PointMedia point={p} badge={false} className="h-9 w-14 rounded-md" />
                  </TableCell>
                  <TableCell className="max-w-0 min-w-48">
                    {canEdit ? (
                      <Link href={`/points/${p.id}/edit`} className="block truncate font-medium hover:underline">
                        {p.title}
                      </Link>
                    ) : (
                      <span className="block truncate font-medium">{p.title}</span>
                    )}
                    <div className="truncate text-xs text-muted-foreground">
                      {mediaSummary(p.media)} · {placeLine(p) || "Unnamed place"}
                      {p.locationPrecision === "approximate" && " · approx. location"}
                      {p.locationPrecision === "obscured" && " · location hidden"}
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-xs whitespace-nowrap text-muted-foreground md:table-cell">
                    {formatCaptured(p.capturedAt, p.timePrecision === "approximate")}
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">
                    <div className="flex max-w-64 flex-wrap gap-1">
                      {p.issueIds.slice(0, 2).map((id) => (
                        <Badge key={id} variant="secondary" className="font-normal">
                          {issueLabel.get(id) ?? id}
                        </Badge>
                      ))}
                      {p.tags.slice(0, 2).map((t) => (
                        <Badge key={t} variant="outline" className="font-normal text-muted-foreground">
                          {t}
                        </Badge>
                      ))}
                      {p.issueIds.length + p.tags.length > 4 && (
                        <span className="text-xs text-muted-foreground">
                          +{Math.max(0, p.issueIds.length - 2) + Math.max(0, p.tags.length - 2)}
                        </span>
                      )}
                    </div>
                    {gaps.length > 0 && (
                      <div className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                        Needs {gaps.map((g) => gapText[g]).join(", ")}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    {storyCount ? (
                      <Badge variant="secondary">
                        {storyCount} {storyCount === 1 ? "story" : "stories"}
                      </Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                    <div className="mt-1 text-xs text-muted-foreground">{p.isPublic ? "Public" : "Not public"}</div>
                  </TableCell>
                  <TableCell className="hidden text-xs whitespace-nowrap text-muted-foreground xl:table-cell">
                    {addedByLabel(p, (id) => staffName.get(id))}
                  </TableCell>
                  <TableCell>
                    <RowMenu point={p} usedIn={storyCount} role={role} />
                  </TableCell>
                </TableRow>
              )
            })}
            {!rows.length && (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                  {total ? (
                    <>
                      This page is past the end.{" "}
                      <Link href={poolHref(filters, pages)} className="underline">
                        Go to the last page
                      </Link>
                    </>
                  ) : q.trim() && !isFiltered({ ...filters, q: "" }) ? (
                    <>No points match “{q}”.</>
                  ) : (
                    <>No points match these filters.</>
                  )}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {total > 0 && (
        <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>
            {rows.length
              ? `${fmt.format(from + 1)}–${fmt.format(from + rows.length)} of ${fmt.format(total)}`
              : `${fmt.format(total)} ${total === 1 ? "point" : "points"}`}
          </span>
          {pages > 1 && (
            <div className="flex items-center gap-2">
              <span className="hidden sm:inline">
                Page {fmt.format(Math.min(page, pages))} of {fmt.format(pages)}
              </span>
              <PageLink href={page > 1 ? poolHref(filters, Math.min(page, pages) - 1) : null} label="Previous page">
                <ChevronLeftIcon />
              </PageLink>
              <PageLink href={page < pages ? poolHref(filters, page + 1) : null} label="Next page">
                <ChevronRightIcon />
              </PageLink>
            </div>
          )}
        </nav>
      )}
    </div>
  )
}

function PageLink({ href, label, children }: { href: string | null; label: string; children: React.ReactNode }) {
  if (!href) {
    return (
      <Button variant="outline" size="icon-sm" disabled aria-label={label}>
        {children}
      </Button>
    )
  }
  return (
    <Button variant="outline" size="icon-sm" asChild>
      <Link href={href} aria-label={label}>
        {children}
      </Link>
    </Button>
  )
}

function RowMenu({ point, usedIn, role }: { point: Point; usedIn: number; role: Role }) {
  const [confirming, setConfirming] = useState(false)
  const canEditAll = can(role, { point: ["edit"] })
  const canEditMetadata = can(role, { point: ["edit-metadata"] })
  const canDelete = can(role, { point: ["delete"] })
  if (!canEditAll && !canEditMetadata && !canDelete) return null
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${point.title}`}>
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {(canEditAll || canEditMetadata) && (
            <DropdownMenuItem asChild>
              <Link href={`/points/${point.id}/edit`}>
                <PencilIcon /> {canEditAll ? "Edit" : "Label"}
              </Link>
            </DropdownMenuItem>
          )}
          {canDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
                <Trash2Icon /> Delete
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDelete
        open={confirming}
        onOpenChange={setConfirming}
        title="Delete this point?"
        description={
          usedIn
            ? `“${point.title}” will also be removed from ${usedIn} ${usedIn === 1 ? "story" : "stories"}. This can't be undone.`
            : `“${point.title}” will be deleted. This can't be undone.`
        }
        action={() => deletePoint(point.id)}
        successMessage="Point deleted"
      />
    </>
  )
}
