"use client"

import { CheckIcon, PlusIcon, SearchIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { PointMedia } from "@/components/points/point-media"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { PointUsageFilter } from "@/lib/data/repository"
import type { Point, PointPage } from "@/lib/domain/schema"
import { poolHref } from "@/lib/points/pool-filters"
import { formatCaptured } from "@/lib/time"
import { placeLine } from "@/lib/points/place-label"

type Results = { key: string; rows: Point[]; total: number; pages: number; error?: boolean }

const ALL = "all"

/**
 * The pool, searched and paged on the server (GET /api/pool), for adding points to the active
 * chapter. "Load more" fetches the next page. Toggling hands the full point to the editor.
 */
export function PointBrowserDialog({
  open,
  onOpenChange,
  chapterLabel,
  inActive,
  chapterOf,
  onToggle,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  chapterLabel: string
  inActive: (pointId: string) => boolean
  /** Which other chapter (1-based label) of this story already has the point, if any. */
  chapterOf: (pointId: string) => string | null
  onToggle: (point: Point) => void
}) {
  const [query, setQuery] = useState("")
  const [debounced, setDebounced] = useState("")
  const [use, setUse] = useState<PointUsageFilter | undefined>()
  const [pages, setPages] = useState(1)
  const [results, setResults] = useState<Results | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 250)
    return () => clearTimeout(t)
  }, [query])

  // One key per search; "Load more" adds pages to it.
  const key = JSON.stringify([debounced.trim(), use])
  const shown = results?.key === key ? results : null
  const wantPages = shown ? pages : 1

  useEffect(() => {
    if (!open) return
    if (shown && shown.pages >= wantPages) return
    const ctrl = new AbortController()
    const page = shown ? shown.pages + 1 : 1
    const href = poolHref({ q: debounced, use }, page).replace("/points", "/api/pool")
    fetch(href, { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status))
        const data = (await res.json()) as PointPage
        setResults((r) =>
          r?.key === key && page > 1
            ? { key, rows: [...r.rows, ...data.rows], total: data.total, pages: page }
            : { key, rows: data.rows, total: data.total, pages: 1 },
        )
      })
      .catch((err: Error) => {
        if (err.name !== "AbortError")
          setResults({ key, rows: shown?.rows ?? [], total: 0, pages: wantPages, error: true })
      })
    return () => ctrl.abort()
  }, [open, key, debounced, use, shown, wantPages])

  const rows = shown?.rows ?? []
  const loading = !shown || shown.pages < wantPages

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add points to {chapterLabel}</DialogTitle>
          <DialogDescription>
            From the pool. Points are shared: adding one here doesn&apos;t remove it from other stories.
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 z-[1] size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setPages(1)
              }}
              placeholder="Search title, place or tag"
              className="pl-8"
              aria-label="Search the pool"
              autoFocus
            />
          </div>
          <Select
            value={use ?? ALL}
            onValueChange={(v) => {
              setUse(v === ALL ? undefined : (v as PointUsageFilter))
              setPages(1)
            }}
          >
            <SelectTrigger className="w-40" aria-label="Story use">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All points</SelectItem>
              <SelectItem value="unused">Not in a story yet</SelectItem>
              <SelectItem value="in-draft">In a draft story</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto" aria-busy={loading}>
          {rows.map((p) => {
            const added = inActive(p.id)
            const elsewhere = chapterOf(p.id)
            return (
              <li key={p.id} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted/60">
                <PointMedia point={p} badge={false} className="h-9 w-14 shrink-0 rounded-md" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{p.title}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {formatCaptured(p.capturedAt, p.timePrecision === "approximate")}
                    {placeLine(p) && ` · ${placeLine(p)}`}
                    {elsewhere && !added && ` · in ${elsewhere}`}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant={added ? "secondary" : "outline"}
                  onClick={() => onToggle(p)}
                  aria-pressed={added}
                >
                  {added ? (
                    <>
                      <CheckIcon /> Added
                    </>
                  ) : (
                    <>
                      <PlusIcon /> {elsewhere ? "Move here" : "Add"}
                    </>
                  )}
                </Button>
              </li>
            )
          })}
          {shown?.error && (
            <li className="py-4 text-center text-sm text-destructive">Couldn&apos;t load points. Try again.</li>
          )}
          {!loading && !shown?.error && !rows.length && (
            <li className="py-8 text-center text-sm text-muted-foreground">No points match.</li>
          )}
          {loading && <li className="py-4 text-center text-sm text-muted-foreground">Loading…</li>}
          {!loading && shown && rows.length < shown.total && (
            <li className="flex justify-center py-2">
              <Button variant="ghost" size="sm" onClick={() => setPages(shown.pages + 1)}>
                Load more ({shown.total - rows.length} left)
              </Button>
            </li>
          )}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
