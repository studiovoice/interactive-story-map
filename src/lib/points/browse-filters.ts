/**
 * The public points list's filters and the URL that holds them, so a filtered list can be shared:
 *
 *   /browse?q=bridge&tag=march&tag=art&from=2026-03-01&to=2026-03-31&type=image
 *          &story=sty_…&bbox=-74.05,40.68,-73.9,40.8&page=2
 *
 * Anything malformed is dropped rather than rejected: a hand-edited or old link still opens the list.
 */
import type { PointPageOptions } from "@/lib/data/repository"
import { pointTypes, type PointType } from "@/lib/domain/schema"

export type BBox = [west: number, south: number, east: number, north: number]

export type BrowseFilters = {
  q: string
  /** Points need all of them. */
  tags: string[]
  /** Captured on or after / on or before, "YYYY-MM-DD". */
  from?: string
  to?: string
  type?: PointType
  story?: string
  /** The map area the list came from ("List these points" on the map). */
  bbox?: BBox
}

type Params = Record<string, string | string[] | undefined>

export const MAX_TAG_FILTERS = 10

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : Array.isArray(v) ? v[0] : undefined)
const all = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v])

/** A real calendar day as "YYYY-MM-DD", or undefined. */
function day(v: string | undefined) {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v) ? v : undefined
}

function bbox(v: string | undefined): BBox | undefined {
  const n = v?.split(",").map(Number)
  if (!n || n.length !== 4 || n.some((x) => !Number.isFinite(x))) return undefined
  const [w, s, e, north] = n
  const lngOk = (x: number) => x >= -180 && x <= 180
  const latOk = (x: number) => x >= -90 && x <= 90
  if (!lngOk(w) || !lngOk(e) || !latOk(s) || !latOk(north) || s >= north) return undefined
  return [w, s, e, north]
}

export function parseBrowseParams(params: Params): { filters: BrowseFilters; page: number } {
  const tags = [
    ...new Set(
      all(params.tag)
        .map((t) => t.trim())
        .filter((t) => t && t.length <= 40),
    ),
  ]
  const type = pointTypes.find((t) => t === one(params.type))
  const story = one(params.story)?.trim()
  return {
    filters: {
      q: (one(params.q) ?? "").slice(0, 200),
      tags: tags.slice(0, MAX_TAG_FILTERS),
      from: day(one(params.from)),
      to: day(one(params.to)),
      type,
      story: story || undefined,
      bbox: bbox(one(params.bbox)),
    },
    page: Math.max(1, Math.floor(Number(one(params.page))) || 1),
  }
}

/** Box corners to 5 decimals (about a metre): plenty for a list, and a tidy URL. */
const coord = (x: number) => String(+x.toFixed(5))

export function browseHref(filters: BrowseFilters, page = 1) {
  const s = new URLSearchParams()
  if (filters.q.trim()) s.set("q", filters.q.trim())
  for (const t of filters.tags) s.append("tag", t)
  if (filters.from) s.set("from", filters.from)
  if (filters.to) s.set("to", filters.to)
  if (filters.type) s.set("type", filters.type)
  if (filters.story) s.set("story", filters.story)
  if (filters.bbox) s.set("bbox", filters.bbox.map(coord).join(","))
  if (page > 1) s.set("page", String(page))
  const q = s.toString()
  return q ? `/browse?${q}` : "/browse"
}

/** Filters → `points.page` options (the audience comes from the session, in `getPointPage`). */
export function toPageOptions(filters: BrowseFilters, page: number, pageSize: number) {
  return {
    q: filters.q,
    tags: filters.tags,
    capturedFrom: filters.from,
    capturedTo: filters.to,
    type: filters.type,
    storyId: filters.story,
    bbox: filters.bbox,
    guestbook: false,
    page,
    pageSize,
  } satisfies Omit<PointPageOptions, "audience">
}

export const hasFilters = (f: BrowseFilters) =>
  !!(f.q.trim() || f.tags.length || f.from || f.to || f.type || f.story || f.bbox)
