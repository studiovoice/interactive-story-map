"use client"

import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  MapIcon,
  MapPinIcon,
  SearchIcon,
  TagIcon,
  XIcon,
} from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { PointListRow, PointType, StoryListItem, TagCount } from "@/lib/domain/schema"
import { browseHref, hasFilters, MAX_TAG_FILTERS, type BrowseFilters } from "@/lib/points/browse-filters"
import { mediaSummary } from "@/lib/points/media"
import { formatCaptured } from "@/lib/time"
import { useViewerRole } from "@/lib/auth/client"
import { cn } from "@/lib/utils"
import { PointMedia } from "./point-media"
import { useUrlQuery } from "./use-url-query"
import { placeLine } from "@/lib/points/place-label"

const fmt = new Intl.NumberFormat("en-US")
const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
const formatDay = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`))

const TYPE_LABELS: Record<PointType, string> = {
  image: "Photos",
  video: "Videos",
  audio: "Audio",
  document: "Documents",
  note: "Notes (no file)",
}

/**
 * The public points list: one page of points (filtered and paged on the server from the URL, see
 * lib/points/browse-filters.ts) as cards. A card opens the point on the map. Every filter change
 * replaces the URL, so the list can be shared as it is.
 */
export function PointBrowser({
  rows,
  total,
  filters,
  page,
  pageSize,
  tags,
  stories,
}: {
  rows: PointListRow[]
  total: number
  filters: BrowseFilters
  page: number
  pageSize: number
  tags: TagCount[]
  stories: StoryListItem[]
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const go = (next: BrowseFilters) => startTransition(() => router.replace(browseHref(next), { scroll: false }))
  const [query, setQuery] = useUrlQuery(filters.q, (q) => go({ ...filters, q }))
  // Other filters keep what's being typed in the search box.
  const set = (patch: Partial<BrowseFilters>) => go({ ...filters, q: query, ...patch })

  const pages = Math.max(1, Math.ceil(total / pageSize))
  const filtered = hasFilters(filters) || !!query.trim()
  const story = filters.story ? stories.find((s) => s.id === filters.story) : undefined

  if (!total && !filtered) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MapPinIcon />
          </EmptyMedia>
          <EmptyTitle>No points yet</EmptyTitle>
          <EmptyDescription>
            Photos, videos, audio and notes will show up here once they&apos;re on the map.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:max-w-xs">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 z-[1] size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search titles, places, tags"
            className="pl-8"
            aria-label="Search points"
          />
        </div>
        <Select
          value={filters.type ?? "any"}
          onValueChange={(v) => set({ type: v === "any" ? undefined : (v as PointType) })}
        >
          <SelectTrigger className="w-40" aria-label="Type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="any">Any type</SelectItem>
            <SelectSeparator />
            {(Object.keys(TYPE_LABELS) as PointType[]).map((t) => (
              <SelectItem key={t} value={t}>
                {TYPE_LABELS[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <TagPicker tags={tags} selected={filters.tags} onChange={(next) => set({ tags: next })} />
        <DatePicker from={filters.from} to={filters.to} onChange={(from, to) => set({ from, to })} />
        {stories.length > 0 && (
          <Select value={filters.story ?? "any"} onValueChange={(v) => set({ story: v === "any" ? undefined : v })}>
            <SelectTrigger className="w-48 max-w-full" aria-label="Story">
              <SelectValue placeholder="Any story">
                {filters.story ? (story?.title ?? "Unknown story") : "Any story"}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">Any story</SelectItem>
              <SelectSeparator />
              {stories.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.title}
                  <span className="text-muted-foreground"> · {s.collectionTitle}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {hasFilters(filters) && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Active filters">
          {filters.bbox && (
            <Chip onRemove={() => set({ bbox: undefined })} label="In the map area">
              <MapIcon /> In the map area
            </Chip>
          )}
          {filters.tags.map((t) => (
            <Chip key={t} onRemove={() => set({ tags: filters.tags.filter((x) => x !== t) })} label={`Tag ${t}`}>
              <TagIcon /> {t}
            </Chip>
          ))}
          {(filters.from || filters.to) && (
            <Chip onRemove={() => set({ from: undefined, to: undefined })} label="Dates">
              <CalendarIcon /> {dateLabel(filters.from, filters.to)}
            </Chip>
          )}
          {filters.type && (
            <Chip onRemove={() => set({ type: undefined })} label={TYPE_LABELS[filters.type]}>
              {TYPE_LABELS[filters.type]}
            </Chip>
          )}
          {filters.story && (
            <Chip onRemove={() => set({ story: undefined })} label="Story">
              {story?.title ?? "Unknown story"}
            </Chip>
          )}
          <Button variant="link" size="sm" className="h-6 px-1 text-xs" onClick={() => go({ q: "", tags: [] })}>
            Clear all
          </Button>
        </div>
      )}

      <div className={cn("transition-opacity", pending && "opacity-60")} aria-busy={pending}>
        {rows.length ? (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {rows.map((p) => (
              <li key={p.id}>
                <PointCard point={p} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border py-12 text-center text-sm text-muted-foreground">
            {total ? (
              <>
                This page is past the end.{" "}
                <Link href={browseHref(filters, pages)} className="underline">
                  Go to the last page
                </Link>
              </>
            ) : (
              <>No points match these filters.</>
            )}
          </p>
        )}
      </div>

      {total > 0 && (pages > 1 || hasFilters(filters)) && (
        <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>
            {/* Only when filtering, to show it worked: the whole archive's size isn't news. */}
            {hasFilters(filters) && `${fmt.format(total)} ${total === 1 ? "match" : "matches"}`}
          </span>
          {pages > 1 && (
            <div className="flex items-center gap-2">
              <span>
                Page {fmt.format(Math.min(page, pages))} of {fmt.format(pages)}
              </span>
              <PageLink href={page > 1 ? browseHref(filters, Math.min(page, pages) - 1) : null} label="Previous page">
                <ChevronLeftIcon />
              </PageLink>
              <PageLink href={page < pages ? browseHref(filters, page + 1) : null} label="Next page">
                <ChevronRightIcon />
              </PageLink>
            </div>
          )}
        </nav>
      )}
    </div>
  )
}

function PointCard({ point }: { point: PointListRow }) {
  const staff = useViewerRole() !== null
  const captured = formatCaptured(point.capturedAt, point.timePrecision === "approximate")
  return (
    <Link
      href={`/map?point=${encodeURIComponent(point.id)}`}
      className="group flex h-full flex-col overflow-hidden rounded-xl border bg-card transition-colors hover:border-foreground/30 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <PointMedia point={point} className="aspect-video w-full" />
      <div className="flex flex-1 flex-col gap-1 p-3">
        <h2 className="line-clamp-2 text-sm leading-snug font-semibold group-hover:underline">{point.title}</h2>
        <p className="truncate text-xs text-muted-foreground">
          {[captured, placeLine(point) || "Unnamed place"].join(" · ")}
        </p>
        <p className="text-xs text-muted-foreground">
          {mediaSummary(point.media)}
          {staff && point.storyCount > 0 && ` · in ${point.storyCount} ${point.storyCount === 1 ? "story" : "stories"}`}
          {/* Only staff get points that aren't. */}
          {!point.isPublic && " · not public"}
        </p>
        {point.tags.length > 0 && (
          <div className="mt-auto flex flex-wrap gap-1 pt-1.5">
            {point.tags.slice(0, 3).map((t) => (
              <Badge key={t} variant="outline" className="font-normal text-muted-foreground">
                {t}
              </Badge>
            ))}
            {point.tags.length > 3 && <span className="text-xs text-muted-foreground">+{point.tags.length - 3}</span>}
          </div>
        )}
      </div>
    </Link>
  )
}

function TagPicker({
  tags,
  selected,
  onChange,
}: {
  tags: TagCount[]
  selected: string[]
  onChange: (tags: string[]) => void
}) {
  const [find, setFind] = useState("")
  const shown = tags.filter((t) => t.tag.toLowerCase().includes(find.trim().toLowerCase()))
  const full = selected.length >= MAX_TAG_FILTERS
  if (!tags.length) return null
  return (
    <Popover onOpenChange={(open) => !open && setFind("")}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="font-normal">
          <TagIcon /> {selected.length ? `Tags (${selected.length})` : "Tags"}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-0">
        <div className="border-b p-2">
          <Input
            value={find}
            onChange={(e) => setFind(e.target.value)}
            placeholder="Find a tag"
            aria-label="Find a tag"
            className="h-8"
          />
        </div>
        <ul className="max-h-64 overflow-y-auto p-1">
          {shown.map(({ tag, count }) => {
            const checked = selected.includes(tag)
            const id = `tag-${tag}`
            return (
              <li key={tag}>
                <Label
                  htmlFor={id}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm font-normal hover:bg-muted"
                >
                  <Checkbox
                    id={id}
                    checked={checked}
                    disabled={!checked && full}
                    onCheckedChange={(on) => onChange(on ? [...selected, tag] : selected.filter((t) => t !== tag))}
                  />
                  <span className="min-w-0 flex-1 truncate">{tag}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{fmt.format(count)}</span>
                </Label>
              </li>
            )
          })}
          {!shown.length && <li className="px-2 py-3 text-center text-xs text-muted-foreground">No tags match</li>}
        </ul>
        <p className="border-t px-3 py-2 text-[11px] text-muted-foreground">
          Points need every tag you pick{full ? ` (up to ${MAX_TAG_FILTERS})` : ""}.
        </p>
      </PopoverContent>
    </Popover>
  )
}

function DatePicker({
  from,
  to,
  onChange,
}: {
  from?: string
  to?: string
  onChange: (from?: string, to?: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState({ from: from ?? "", to: to ?? "" })
  function toggle(next: boolean) {
    // Start from what's applied each time it opens.
    if (next) setDraft({ from: from ?? "", to: to ?? "" })
    setOpen(next)
  }
  function apply(e: React.FormEvent) {
    e.preventDefault()
    let [a, b] = [draft.from || undefined, draft.to || undefined]
    if (a && b && a > b) [a, b] = [b, a]
    onChange(a, b)
    setOpen(false)
  }
  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="font-normal">
          <CalendarIcon /> {from || to ? dateLabel(from, to) : "Any time"}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <form onSubmit={apply} className="flex flex-col gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="browse-from">From</Label>
            <Input
              id="browse-from"
              type="date"
              value={draft.from}
              onChange={(e) => setDraft((d) => ({ ...d, from: e.target.value }))}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="browse-to">To</Label>
            <Input
              id="browse-to"
              type="date"
              value={draft.to}
              onChange={(e) => setDraft((d) => ({ ...d, to: e.target.value }))}
            />
          </div>
          <p className="text-[11px] text-muted-foreground">
            The day it happened, in local time. Points without a time are left out.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setDraft({ from: "", to: "" })}>
              Clear
            </Button>
            <Button type="submit" size="sm">
              Apply
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}

function dateLabel(from?: string, to?: string) {
  if (from && to) return from === to ? formatDay(from) : `${formatDay(from)} – ${formatDay(to)}`
  if (from) return `From ${formatDay(from)}`
  return `Until ${formatDay(to!)}`
}

function Chip({ children, label, onRemove }: { children: React.ReactNode; label: string; onRemove: () => void }) {
  return (
    <Badge variant="secondary" className="gap-1 py-0.5 pr-0.5 pl-2 font-normal [&>svg]:size-3">
      {children}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove filter: ${label}`}
        className="ml-0.5 grid size-4 place-items-center rounded-full hover:bg-foreground/10"
      >
        <XIcon className="size-3" />
      </button>
    </Badge>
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
