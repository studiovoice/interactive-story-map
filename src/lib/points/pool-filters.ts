/**
 * The pool's filters (staff, `/points`) and the URL that holds them:
 *
 *   /points?q=bridge&from=staff&by=usr_…&issue=racism&space=bridges&use=unused&missing=any&type=image&page=2
 *
 * Anything malformed is dropped rather than rejected, so an old or hand-edited link still opens.
 * The pool is accepted points; screening (submitted) and rejected points get their own pages.
 */
import {
  missingLabels,
  pointUsageFilters,
  type MissingLabel,
  type PointPageOptions,
  type PointUsageFilter,
} from "@/lib/data/repository"
import { pointSources, pointTypes, type Point, type PointSource, type PointType } from "@/lib/domain/schema"

const poolSources = [...pointSources, "guestbook"] as const
export type PoolSource = PointSource | "guestbook"

export type PoolFilters = {
  q: string
  /** `public`: from the Share form. */
  from?: PoolSource
  /** A staff member's id: points they added. */
  by?: string
  issue?: string
  space?: string
  use?: PointUsageFilter
  missing?: MissingLabel
  type?: PointType
}

type Params = Record<string, string | string[] | undefined>

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : Array.isArray(v) ? v[0] : undefined)
const pick = <T extends string>(list: readonly T[], v: string | undefined) => list.find((x) => x === v)
/** An id-like value (slugs, `usr_…`), or undefined. */
const id = (v: string | undefined) => (v && /^[\w-]{1,80}$/.test(v) ? v : undefined)

export function parsePoolParams(params: Params): { filters: PoolFilters; page: number } {
  const filters: PoolFilters = {
    q: one(params.q)?.slice(0, 200) ?? "",
    from: pick(poolSources, one(params.from)),
    by: id(one(params.by)),
    issue: id(one(params.issue)),
    space: id(one(params.space)),
    use: pick(pointUsageFilters, one(params.use)),
    missing: pick(missingLabels, one(params.missing)),
    type: pick(pointTypes, one(params.type)),
  }
  return { filters, page: Math.max(1, Math.floor(Number(one(params.page))) || 1) }
}

export function poolHref(filters: PoolFilters, page = 1): string {
  const params = new URLSearchParams()
  if (filters.q.trim()) params.set("q", filters.q.trim())
  for (const key of ["from", "by", "issue", "space", "use", "missing", "type"] as const) {
    const value = filters[key]
    if (value) params.set(key, value)
  }
  if (page > 1) params.set("page", String(page))
  const s = params.toString()
  return s ? `/points?${s}` : "/points"
}

/** Whether anything narrows the list (for the empty state). */
export const isFiltered = (f: PoolFilters) =>
  !!(f.q.trim() || f.from || f.by || f.issue || f.space || f.use || f.missing || f.type)

export function poolPageOptions(f: PoolFilters, page: number): Omit<PointPageOptions, "audience"> {
  return {
    status: "accepted",
    q: f.q,
    source: f.from === "guestbook" ? undefined : f.from,
    guestbook: f.from === "guestbook" ? true : f.from === "public" ? false : undefined,
    createdBy: f.by,
    issueId: f.issue,
    spaceTypeId: f.space,
    usage: f.use,
    missing: f.missing,
    type: f.type,
    page,
  }
}

/** Which labels a point still needs, matching the store's `missing` filter. Guestbook entries need none. */
export function labelGaps(
  point: Pick<Point, "issueIds" | "capturedAt" | "media" | "guestbook">,
): Exclude<MissingLabel, "any">[] {
  if (point.guestbook) return []
  const gaps: Exclude<MissingLabel, "any">[] = []
  if (!point.issueIds.length) gaps.push("issues")
  if (!point.capturedAt) gaps.push("time")
  if (point.media.some((m) => !m.spaceTypeId)) gaps.push("space-type")
  return gaps
}

export const missingLabelText: Record<MissingLabel, string> = {
  any: "Missing any label",
  issues: "No issue",
  time: "No time",
  "space-type": "A file without a space type",
}
