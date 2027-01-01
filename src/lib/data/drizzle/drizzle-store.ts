/**
 * `DataStore` on Postgres via Drizzle. The contract tests in `src/lib/data/__tests__` describe
 * how it behaves. Takes the db so tests can pass PGlite or a test database;
 * the app gets its db from `./client.ts`.
 */
import { randomUUID } from "node:crypto"
import {
  and,
  asc,
  count,
  countDistinct,
  desc,
  eq,
  getTableColumns,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm"
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core"
import {
  chapterDraftSchema,
  collectionInputSchema,
  pointInputSchema,
  pointStatusSchema,
  storyInputSchema,
  type AuditAction,
  type AuditEntry,
  type AuditEntryInput,
  type StoryStatus,
  type ChapterWithPoints,
  type CollectionSummary,
  type PublishedStory,
  type LngLat,
  type MediaAsset,
  type MediaJobPayload,
  type MediaKind,
  type Place,
  NO_PLACE,
  type MapPoint,
  type StoredPoint,
  type PointStatus,
  type PointUsage,
  type StoryDetail,
  type StorySummary,
} from "@/lib/domain/schema"
import { newId } from "@/lib/ids"
import { normalizePointLocation } from "@/lib/location"
import {
  NotFoundError,
  WorkflowError,
  pageBounds,
  type Audience,
  type DataStore,
  type MissingLabel,
  type PointPageOptions,
  type PointUsageFilter,
} from "@/lib/data/repository"
import {
  fromCollection,
  fromPoint,
  fromStory,
  likePattern,
  toChapter,
  toChapterPoint,
  toCollection,
  toJob,
  toLocalDateTime,
  searchText,
  toPoint,
  toStory,
} from "./mappers"
import { users } from "./auth-schema"
import { moderationRepository } from "./moderation"
import {
  auditLog,
  chapterPoints,
  chapters,
  collections,
  featuredStories,
  issues,
  jobs,
  points,
  reports,
  requestLimits,
  schema,
  spaceTypes,
  stories,
} from "./schema"

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- works with any pg driver (postgres.js, PGlite)
export type Db = PgDatabase<PgQueryResultHKT, typeof schema, any>

const now = () => new Date()

/** A `timestamp` aggregate as text, so no driver turns it into a zone-shifted Date. */
const localText = (expr: SQL) => sql<string | null>`to_char(${expr}, 'YYYY-MM-DD"T"HH24:MI:SS')`

const point4326 = ([lng, lat]: LngLat) => sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)`

/**
 * `"table"."column"` for correlated subqueries. Drizzle prints `${table.column}` unqualified in
 * single-table selects, which would bind to the subquery's own table instead of the outer one.
 */
const outer = (table: "points" | "collections" | "stories" | "chapters", column: string) =>
  sql.raw(`"${table}"."${column}"`)

/* ───────────── read helpers (shared by reads and by writes inside transactions) ───────────── */

/*
 * What the public may see (docs/content-workflow.md, "From submission to published story"):
 * - a story when it's published and not held;
 * - a point when it's accepted, not held, and in at least one such story.
 * Staff see everything. Every read that differs takes the audience and uses these, so the rule
 * lives here once.
 */

/** The stories `audience` may see, as a condition on `stories` (undefined: all of them). */
const visibleStories = (audience: Audience) =>
  audience === "public" ? and(eq(stories.status, "published"), isNull(stories.heldAt)) : undefined

/** A point's own part of the rule (accepted, not held), without the story part. */
const usablePoint = sql`"points"."status" = 'accepted' and "points"."held_at" is null`

/**
 * TEMPORARY: points imported from the old platform are public without a story. They're the staff
 * points that kept their old created date and have a file in our bucket (the sample points in
 * data/seed.json are as old, but have none). To undo, delete this and its two uses
 * (`visiblePoints`, `mapList`).
 */
const importedPoint = sql`("points"."source" = 'staff' and "points"."created_at" < '2026-04-01T00:00:00Z'
  and "points"."media" @> '[{"source": "storage"}]'::jsonb)`

/**
 * The points `audience` may see, as a condition on `points` (undefined: all of them). Columns are
 * written out in full: Drizzle prints them unqualified in single-table selects, which would bind
 * to the subquery's tables.
 */
const visiblePoints = (audience: Audience) =>
  audience === "public"
    ? sql`(${usablePoint} and (${importedPoint} or exists (
        select 1 from ${chapterPoints} cp
        join ${chapters} ch on ch.id = cp.chapter_id
        join ${stories} s on s.id = ch.story_id
        where cp.point_id = "points"."id" and s.status = 'published' and s.held_at is null)))`
    : audience === "staff"
      ? eq(points.status, "accepted")
      : undefined

/**
 * The points `audience` gets in lists, searches and maps. Like `visiblePoints`, but screeners only
 * get rejected ones by asking for that `status`: they've been turned down, and are only kept a while.
 */
const listedPoints = (audience: Audience, status?: PointStatus) =>
  audience === "screener" && !status ? ne(points.status, "rejected") : visiblePoints(audience)

/** Maps, their search and Browse leave out guestbook entries (lib/guestbook.ts). */
const notGuestbook = isNull(points.guestbook)

/** Columns for holding (a reason) or releasing (null) a point or story. */
const holdValues = (reason: string | null) =>
  reason === null ? { heldAt: null, heldReason: null } : { heldAt: now(), heldReason: reason.trim() || "Held" }

/** Columns that clear a story's last submission and review. */
const noReview = { reviewedAt: null, reviewedBy: null, reviewNote: null } as const

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** `PointPageOptions` filters as one condition on `points` (undefined: no filter). */
function pointFilters(opts: PointPageOptions): SQL | undefined {
  const q = opts.q?.trim()
  const tags = opts.tags?.filter(Boolean) ?? []
  for (const day of [opts.capturedFrom, opts.capturedTo]) {
    if (day !== undefined && !DAY.test(day)) throw new TypeError(`Expected a YYYY-MM-DD date, got "${day}"`)
  }
  return and(
    q ? sql`${points.searchText} like ${likePattern(q)}` : undefined,
    opts.source ? eq(points.source, opts.source) : undefined,
    opts.guestbook === undefined ? undefined : opts.guestbook ? isNotNull(points.guestbook) : notGuestbook,
    opts.createdBy ? eq(points.createdBy, opts.createdBy) : undefined,
    opts.processingStatus ? eq(points.processingStatus, opts.processingStatus) : undefined,
    tags.length ? sql`${points.tags} @> array[${sql.join(tags.map((t) => sql`${t}`), sql`, `)}]::text[]` : undefined,
    opts.capturedFrom ? sql`${points.capturedAt} >= ${opts.capturedFrom}::date` : undefined,
    // Through the end of that day.
    opts.capturedTo ? sql`${points.capturedAt} < ${opts.capturedTo}::date + 1` : undefined,
    opts.type === "note"
      ? sql`jsonb_array_length(${points.media}) = 0`
      : opts.type
        ? sql`${points.media} @> ${JSON.stringify([{ kind: opts.type }])}::jsonb`
        : undefined,
    opts.bbox ? inBox(opts.bbox) : undefined,
    listedPoints(opts.audience, opts.status),
    opts.status ? eq(points.status, opts.status) : undefined,
    opts.issueId ? sql`${points.issueIds} @> array[${opts.issueId}]::text[]` : undefined,
    // `@>` on the media list uses points_media_idx.
    opts.spaceTypeId ? sql`${points.media} @> ${JSON.stringify([{ spaceTypeId: opts.spaceTypeId }])}::jsonb` : undefined,
    usageFilter(opts.usage),
    missingFilter(opts.missing),
    opts.storyId
      ? sql`exists (
          select 1 from ${chapterPoints} cp
          join ${chapters} ch on ch.id = cp.chapter_id
          join ${stories} s on s.id = ch.story_id
          where cp.point_id = ${outer("points", "id")} and s.id = ${opts.storyId}
            ${opts.audience === "public" ? sql`and s.status = 'published' and s.held_at is null` : sql``})`
      : undefined,
  )
}

/** In no story, or in at least one draft story (staff filters; drafts aren't public anyway). */
function usageFilter(usage: PointUsageFilter | undefined): SQL | undefined {
  if (!usage) return undefined
  const inStory = (where: SQL) => sql`exists (
    select 1 from ${chapterPoints} cp
    join ${chapters} ch on ch.id = cp.chapter_id
    join ${stories} s on s.id = ch.story_id
    where cp.point_id = ${outer("points", "id")} ${where})`
  return usage === "unused" ? sql`not ${inStory(sql``)}` : inStory(sql`and s.status = 'draft'`)
}

/** Points still to label: no issue, no time, or a file without a space type. Guestbook entries need none. */
function missingFilter(missing: MissingLabel | undefined): SQL | undefined {
  if (!missing) return undefined
  const noIssues = sql`cardinality(${points.issueIds}) = 0`
  const noTime = sql`${points.capturedAt} is null`
  const fileWithoutSpaceType = sql`exists (select 1 from jsonb_array_elements(${points.media}) f where not f ? 'spaceTypeId')`
  if (missing === "issues") return and(notGuestbook, noIssues)
  if (missing === "time") return and(notGuestbook, noTime)
  if (missing === "space-type") return and(notGuestbook, fileWithoutSpaceType)
  return and(notGuestbook, sql`(${noIssues} or ${noTime} or ${fileWithoutSpaceType})`)
}

/** `points.location` inside [west, south, east, north], split in two across the antimeridian. */
function inBox([west, south, east, north]: [number, number, number, number]): SQL {
  const box = (w: number, e: number) => sql`${points.location} && ST_MakeEnvelope(${w}, ${south}, ${e}, ${north}, 4326)`
  return west <= east ? box(west, east) : sql`(${box(west, 180)} or ${box(-180, east)})`
}

const sameStoredFile = (a: MediaAsset, b: MediaAsset) =>
  a.id === b.id && a.source === "storage" && b.source === "storage" && a.storageKey === b.storageKey

/**
 * `processedAt` and `thumbnailKey` only come from processing: kept for a file the point already had
 * (same id and key), dropped from anything a form sends.
 */
function keepProcessing(next: MediaAsset[], prev: MediaAsset[]): MediaAsset[] {
  return next.map((asset) => {
    const copy = { ...asset }
    delete copy.processedAt
    delete copy.thumbnailKey
    const old = prev.find((p) => sameStoredFile(p, asset))
    if (old?.processedAt) copy.processedAt = old.processedAt
    if (old?.thumbnailKey) copy.thumbnailKey = old.thumbnailKey
    return copy
  })
}

/** Saved files (under `points/`) the point didn't have before: each needs processing. */
const newStoredFiles = (next: MediaAsset[], prev: MediaAsset[]) =>
  next.filter(
    (m) => m.source === "storage" && m.storageKey?.startsWith("points/") && !prev.some((p) => sameStoredFile(p, m)),
  )

async function queueProcessing(db: Db, pointId: string, files: MediaAsset[]) {
  if (!files.length) return
  await db
    .insert(jobs)
    .values(files.map((m) => ({ id: newId("job"), kind: "media.process" as const, payload: { pointId, mediaId: m.id } })))
}

/** A point's area names: the ones given (looked up now), or none yet (a job will look them up). */
const placeFields = (place: Place | undefined) =>
  place ? { ...place, placeGeocodedAt: now().toISOString() } : { ...NO_PLACE, placeGeocodedAt: null }

async function queueGeocode(db: Db, pointId: string) {
  await db.insert(jobs).values({ id: newId("job"), kind: "point.geocode", payload: { pointId } })
}

const sameSpot = (a: LngLat, b: LngLat) => a[0] === b[0] && a[1] === b[1]

/** Delay before retry number `attempts`: 30 s, 1 min, 2 min… at most an hour. */
const retryDelayMs = (attempts: number) => Math.min(30_000 * 2 ** Math.max(0, attempts - 1), 60 * 60_000)

async function getPointRow(db: Db, id: string, forUpdate = false) {
  const q = db.select().from(points).where(eq(points.id, id))
  const [row] = forUpdate ? await q.for("update") : await q
  return row ?? null
}

/** Stories/chapters `audience` may see that use each point (or only `onlyId`), keyed by point id. */
async function usageMap(db: Db, audience: Audience, onlyId?: string): Promise<Record<string, PointUsage[]>> {
  const rows = await db
    .select({
      pointId: chapterPoints.pointId,
      storyId: stories.id,
      storyTitle: stories.title,
      storyStatus: stories.status,
      collectionId: collections.id,
      collectionTitle: collections.title,
      chapterId: chapters.id,
      // Index among the story's chapters (positions are kept 0..n-1, but don't rely on it).
      chapterIndex: sql<number>`(select count(*) from ${chapters} c2 where c2.story_id = ${outer("chapters", "story_id")} and c2.position < ${outer("chapters", "position")})`.mapWith(
        Number,
      ),
      chapterTitle: chapters.title,
    })
    .from(chapterPoints)
    .innerJoin(chapters, eq(chapters.id, chapterPoints.chapterId))
    .innerJoin(stories, eq(stories.id, chapters.storyId))
    .innerJoin(collections, eq(collections.id, stories.collectionId))
    .where(and(onlyId ? eq(chapterPoints.pointId, onlyId) : undefined, visibleStories(audience)))
    .orderBy(asc(stories.createdAt), asc(stories.id), asc(chapters.position))

  const out: Record<string, PointUsage[]> = {}
  for (const { pointId, ...usage } of rows) (out[pointId] ??= []).push(usage)
  return out
}

async function storyDetail(db: Db, storyId: string, audience: Audience): Promise<StoryDetail | null> {
  const [row] = await db
    .select({ story: stories, collection: collections })
    .from(stories)
    .innerJoin(collections, eq(collections.id, stories.collectionId))
    .where(and(eq(stories.id, storyId), visibleStories(audience)))
  if (!row) return null

  const chapterRows = await db.select().from(chapters).where(eq(chapters.storyId, storyId)).orderBy(asc(chapters.position))
  const memberRows = chapterRows.length
    ? await db
        .select({ cp: chapterPoints, point: points })
        .from(chapterPoints)
        .innerJoin(points, eq(points.id, chapterPoints.pointId))
        .where(
          and(
            inArray(
              chapterPoints.chapterId,
              chapterRows.map((c) => c.id),
            ),
            // The story is visible, so only the point's own part of the rule is left: playback skips
            // points that were rejected or are held, while the story stays up.
            audience === "public" ? usablePoint : undefined,
          ),
        )
        .orderBy(asc(chapterPoints.position))
    : []

  const byChapter = new Map<string, ChapterWithPoints["points"]>()
  for (const { cp, point } of memberRows) {
    const list = byChapter.get(cp.chapterId) ?? []
    list.push({ ...toChapterPoint(cp), point: toPoint(point) })
    byChapter.set(cp.chapterId, list)
  }
  return {
    ...toStory(row.story),
    collection: toCollection(row.collection),
    chapters: chapterRows.map((c) => ({ ...toChapter(c), points: byChapter.get(c.id) ?? [] })),
  }
}

/** The order of `points.page`. `updated`'s `nulls last` matches points_updated_at_idx. */
function pageOrder(sort: PointPageOptions["sort"] = "updated"): SQL[] {
  if (sort === "oldest") return [asc(points.createdAt), asc(points.id)]
  if (sort === "screened") return [sql`${points.screenedAt} desc nulls last`, asc(points.id)]
  return [sql`${points.updatedAt} desc nulls last`, asc(points.id)]
}

/* ───────────── the store ───────────── */

export type StoreOptions = {
  /**
   * Off (MEDIA_PROCESSING=off, prototypes only): submissions don't wait for their files, and the
   * public is served unprocessed files. Jobs are still queued, for when it's turned back on.
   */
  mediaProcessing?: boolean
}

export function createDrizzleStore(db: Db, { mediaProcessing = true }: StoreOptions = {}): DataStore {
  /**
   * Move a story from one of `from` to `to` and record `action`, in one transaction. The update only
   * matches a story still in `from`, so two reviewers can't both act on it.
   */
  async function moveStory(
    id: string,
    move: { from: StoryStatus[]; to: StoryStatus; set?: Partial<typeof stories.$inferInsert>; refusal: string },
    audit: { action: AuditAction; by: string; note?: string | null },
  ) {
    return db.transaction(async (tx) => {
      const [row] = await tx
        .update(stories)
        .set({ ...move.set, status: move.to, updatedAt: now() })
        .where(and(eq(stories.id, id), inArray(stories.status, move.from)))
        .returning()
      if (!row) {
        const [current] = await tx.select({ status: stories.status }).from(stories).where(eq(stories.id, id))
        if (!current) throw new NotFoundError("Story", id)
        throw new WorkflowError(`${move.refusal} (this story is ${current.status.replace("_", " ")})`)
      }
      await insertAudit(tx, {
        actorId: audit.by,
        action: audit.action,
        entityType: "story",
        entityId: id,
        note: audit.note,
        details: { title: row.title },
      })
      return toStory(row)
    })
  }

  return {
    points: {
      async list() {
        const rows = await db.select().from(points).orderBy(desc(points.updatedAt), asc(points.id))
        return rows.map(toPoint)
      },
      async get(id) {
        const row = await getPointRow(db, id)
        return row ? toPoint(row) : null
      },
      async create(input, origin = { source: "staff", createdBy: null }, options = {}) {
        const parsed = pointInputSchema.parse(input)
        const ts = now().toISOString()
        const isPublic = origin.source === "public"
        if (isPublic && !origin.termsVersion.trim()) throw new WorkflowError("A submission needs agreed terms")
        const point: StoredPoint = {
          ...parsed,
          ...normalizePointLocation(parsed, undefined, options.shift),
          media: keepProcessing(parsed.media, []),
          ...placeFields(options.place),
          // Public submissions wait for screening; staff points go straight to the pool.
          status: isPublic ? "submitted" : "accepted",
          heldAt: null,
          heldReason: null,
          screenedAt: null,
          screenedBy: null,
          rejectedReason: null,
          // A submission's files are processed (hidden data removed) before anyone screens it.
          processingStatus:
            mediaProcessing && isPublic && newStoredFiles(parsed.media, []).length ? "processing" : "ready",
          termsVersion: isPublic ? origin.termsVersion.trim() : null,
          termsAgreedAt: isPublic ? ts : null,
          submitterHash: isPublic ? (origin.submitterHash ?? null) : null,
          source: origin.source,
          guestbook: isPublic ? (origin.guestbook ?? null) : null,
          createdBy: isPublic ? null : origin.createdBy,
          id: newId("pt"),
          createdAt: ts,
          updatedAt: ts,
        }
        await checkLabels(db, point)
        return db.transaction(async (tx) => {
          const [row] = await tx.insert(points).values(fromPoint(point)).returning()
          await queueProcessing(tx, point.id, newStoredFiles(point.media, []))
          if (!options.place) await queueGeocode(tx, point.id)
          return toPoint(row)
        })
      },
      async update(id, input, options = {}) {
        return db.transaction(async (tx) => {
          const prevRow = await getPointRow(tx, id, true)
          if (!prevRow) throw new NotFoundError("Point", id)
          const prev = toPoint(prevRow)
          const merged = pointInputSchema.parse({ ...prev, ...input })
          const added = newStoredFiles(merged.media, prev.media)
          const located = normalizePointLocation(merged, prev, options.shift)
          // Moved (or obscured anew, which shifts it): its old area names may be wrong now.
          const moved = !sameSpot(located.location, prev.location)
          const next: StoredPoint = {
            ...prev,
            ...merged,
            ...located,
            ...(moved ? placeFields(options.place) : {}),
            media: keepProcessing(merged.media, prev.media),
            // A submission gaining files waits for them again before screening.
            ...(mediaProcessing && prev.status === "submitted" && added.length
              ? { processingStatus: "processing" as const }
              : {}),
            updatedAt: now().toISOString(),
          }
          await checkLabels(tx, next)
          const row = fromPoint(next)
          const [updated] = await tx
            .update(points)
            .set({ ...row, id: undefined, createdAt: undefined })
            .where(eq(points.id, id))
            .returning()
          await queueProcessing(tx, id, added)
          if (moved && !options.place) await queueGeocode(tx, id)
          return toPoint(updated)
        })
      },
      async delete(id) {
        // chapter_points rows go with it (ON DELETE CASCADE).
        await db.delete(points).where(eq(points.id, id))
      },
      // Workflow state isn't an edit: neither changes `updatedAt`.
      async setStatus(id, status) {
        const [row] = await db
          .update(points)
          .set({ status: pointStatusSchema.parse(status) })
          .where(eq(points.id, id))
          .returning()
        if (!row) throw new NotFoundError("Point", id)
        return toPoint(row)
      },
      async setHold(id, reason) {
        const [row] = await db.update(points).set(holdValues(reason)).where(eq(points.id, id)).returning()
        if (!row) throw new NotFoundError("Point", id)
        return toPoint(row)
      },
      async screen(ids, decision) {
        if (!ids.length) return []
        const reason = decision.accept ? null : decision.reason.trim()
        if (!decision.accept && !reason) throw new WorkflowError("Say why it's rejected")
        return db.transaction(async (tx) => {
          const rows = await tx
            .update(points)
            .set({
              status: decision.accept ? "accepted" : "rejected",
              screenedAt: now(),
              screenedBy: decision.by,
              rejectedReason: reason,
            })
            .where(and(inArray(points.id, ids), eq(points.status, "submitted"), eq(points.processingStatus, "ready")))
            .returning()
          for (const row of rows) {
            await insertAudit(tx, {
              actorId: decision.by,
              action: decision.accept ? "point.accept" : "point.reject",
              entityType: "point",
              entityId: row.id,
              note: reason,
              details: { title: row.title },
            })
          }
          return rows.map(toPoint)
        })
      },
      async restore(id, by) {
        return db.transaction(async (tx) => {
          const [row] = await tx
            .update(points)
            .set({ status: "submitted", screenedAt: null, screenedBy: null, rejectedReason: null })
            .where(and(eq(points.id, id), eq(points.status, "rejected")))
            .returning()
          if (!row) {
            const [current] = await tx.select({ status: points.status }).from(points).where(eq(points.id, id))
            if (!current) throw new NotFoundError("Point", id)
            throw new WorkflowError(`Only a rejected submission can be restored (this one is ${current.status})`)
          }
          await insertAudit(tx, {
            actorId: by,
            action: "point.restore",
            entityType: "point",
            entityId: id,
            details: { title: row.title },
          })
          return toPoint(row)
        })
      },
      async deleteSubmissions(ids, by, note) {
        if (!ids.length) return []
        return db.transaction(async (tx) => {
          const rows = await tx
            .delete(points)
            .where(and(inArray(points.id, ids), inArray(points.status, ["submitted", "rejected"])))
            .returning()
          for (const row of rows) {
            await insertAudit(tx, {
              actorId: by,
              action: "point.delete",
              entityType: "point",
              entityId: row.id,
              note,
              details: { title: row.title, status: row.status },
            })
          }
          return rows.map(toPoint)
        })
      },
      async purgeRejected(before) {
        return db.transaction(async (tx) => {
          const rows = await tx
            .delete(points)
            .where(and(eq(points.status, "rejected"), sql`${points.screenedAt} < ${before.toISOString()}`))
            .returning()
          for (const row of rows) {
            await insertAudit(tx, {
              actorId: null,
              action: "point.delete",
              entityType: "point",
              entityId: row.id,
              note: "Purged: rejected over 30 days ago",
              details: { title: row.title, rejectedReason: row.rejectedReason },
            })
          }
          return rows.map(toPoint)
        })
      },
      async countSubmitted() {
        const [{ n }] = await db
          .select({ n: count() })
          .from(points)
          .where(and(eq(points.status, "submitted"), eq(points.processingStatus, "ready")))
        return n
      },
      async clearSubmitterHashes(before) {
        const rows = await db
          .update(points)
          .set({ submitterHash: null })
          .where(and(sql`${points.submitterHash} is not null`, sql`${points.createdAt} < ${before.toISOString()}`))
          .returning({ id: points.id })
        return rows.length
      },
      async mediaOwner(mediaId, { audience }) {
        const [row] = await db
          .select({ id: points.id })
          .from(points)
          // `@>` on the media list uses points_media_idx.
          .where(
            and(
              sql`${points.media} @> ${JSON.stringify([{ id: mediaId }])}::jsonb`,
              visiblePoints(audience),
              audience === "public" && mediaProcessing
                ? sql`jsonb_path_exists(${points.media}, '$[*] ? (@.id == $id && exists(@.processedAt))', jsonb_build_object('id', ${mediaId}::text))`
                : undefined,
            ),
          )
          .limit(1)
        return row?.id ?? null
      },
      async mediaProcessed(pointId, mediaId, result) {
        return db.transaction(async (tx) => {
          const row = await getPointRow(tx, pointId, true)
          const point = row ? toPoint(row) : null
          const file = point?.media.find(
            (m) => m.id === mediaId && m.source === "storage" && m.storageKey === result.storageKey,
          )
          if (!point || !file) return "gone"
          const media = point.media.map((m) => {
            if (m !== file) return m
            const done: MediaAsset = { ...m, processedAt: now().toISOString() }
            if (result.thumbnailKey) done.thumbnailKey = result.thumbnailKey
            else delete done.thumbnailKey
            return done
          })
          const allDone = media.every((m) => m.source !== "storage" || m.processedAt)
          await tx
            .update(points)
            .set({ media, ...(point.processingStatus === "processing" && allDone ? { processingStatus: "ready" } : {}) })
            .where(eq(points.id, pointId))
          return "saved"
        })
      },
      async mediaFailed(pointId, mediaId) {
        await db
          .update(points)
          .set({ processingStatus: "failed" })
          .where(
            and(
              eq(points.id, pointId),
              eq(points.processingStatus, "processing"),
              sql`${points.media} @> ${JSON.stringify([{ id: mediaId }])}::jsonb`,
            ),
          )
      },
      async setPlace(id, place, forLocation) {
        return db.transaction(async (tx) => {
          const row = await getPointRow(tx, id, true)
          if (!row) return "gone"
          const point = toPoint(row)
          if (!sameSpot(point.location, forLocation)) return "moved"
          const next = { ...point, ...placeFields(place) }
          await tx
            .update(points)
            .set({ ...place, placeGeocodedAt: new Date(next.placeGeocodedAt!), searchText: searchText(next) })
            .where(eq(points.id, id))
          return "saved"
        })
      },
      async retryProcessing(id) {
        return db.transaction(async (tx) => {
          const row = await getPointRow(tx, id, true)
          if (!row) throw new NotFoundError("Point", id)
          const point = toPoint(row)
          // Files already waiting for a worker aren't queued twice.
          const waiting = new Set(
            (
              await tx
                .select({ payload: jobs.payload })
                .from(jobs)
                .where(
                  and(
                    eq(jobs.kind, "media.process"),
                    sql`${jobs.payload} ->> 'pointId' = ${id}`,
                    inArray(jobs.status, ["queued", "running"]),
                  ),
                )
            ).map((j) => (j.payload as MediaJobPayload).mediaId),
          )
          const files = newStoredFiles(point.media, []).filter((m) => !m.processedAt && !waiting.has(m.id))
          await queueProcessing(tx, id, files)
          const unprocessed = newStoredFiles(point.media, []).some((m) => !m.processedAt)
          if (mediaProcessing && point.status === "submitted" && unprocessed && point.processingStatus !== "processing") {
            await tx.update(points).set({ processingStatus: "processing" }).where(eq(points.id, id))
          }
          return files.length
        })
      },
      async processingCounts() {
        const rows = await db
          .select({ status: points.processingStatus, n: count() })
          .from(points)
          .where(and(eq(points.status, "submitted"), inArray(points.processingStatus, ["processing", "failed"])))
          .groupBy(points.processingStatus)
        const n = (status: string) => rows.find((r) => r.status === status)?.n ?? 0
        return { processing: n("processing"), failed: n("failed") }
      },
      async mapList({ audience, status, linkedId }) {
        // Runs over every point, so both derived fields are computed set-wise: a per-row subquery
        // (unnesting `media`, or an `exists` per point) made this ~4x slower at 100k points.
        const used = db
          .selectDistinct({ pointId: chapterPoints.pointId })
          .from(chapterPoints)
          .innerJoin(chapters, eq(chapters.id, chapterPoints.chapterId))
          .innerJoin(stories, eq(stories.id, chapters.storyId))
          .where(visibleStories("public"))
          .as("used")
        // The public rule through this join (`used` only has published stories), not `visiblePoints`'
        // per-row `exists`: same result, and this read runs over every point.
        const isPublic = sql<boolean>`((${used.pointId} is not null or ${importedPoint}) and ${usablePoint})`
        const inList = and(listedPoints(audience, status), notGuestbook)
        const listed = linkedId ? or(inList, and(eq(points.id, linkedId), visiblePoints(audience))) : inList
        const rows = await db
          .select({
            id: points.id,
            title: points.title,
            // JSON path keeps array order.
            mediaKinds: sql<MediaKind[]>`jsonb_path_query_array(${points.media}, '$[*].kind')`,
            location: points.location,
            locationPrecision: points.locationPrecision,
            locationRadiusM: points.locationRadiusM,
            isPublic,
          })
          .from(points)
          .leftJoin(used, eq(used.pointId, points.id))
          .where(
            and(
              audience === "public" ? and(isPublic, notGuestbook) : listed,
              status ? eq(points.status, status) : undefined,
            ),
          )
          .orderBy(asc(points.createdAt), asc(points.id))
        return rows.map((r): MapPoint => ({ ...r, location: [r.location[0], r.location[1]] }))
      },
      async detail(id, { audience }) {
        const [row] = await db
          .select()
          .from(points)
          .where(and(eq(points.id, id), visiblePoints(audience)))
        if (!row) return null
        return { point: toPoint(row), usage: (await usageMap(db, audience, id))[id] ?? [] }
      },
      async search({ q, near, limit = 5, maxIds = 5000, audience }) {
        const where = and(q.trim() ? sql`${points.searchText} like ${likePattern(q)}` : undefined, listedPoints(audience), notGuestbook)
        const order = near
          ? [sql`${points.location}::geography <-> ${point4326(near)}::geography`, asc(points.id)]
          : [asc(points.createdAt), asc(points.id)]
        const matches = await db
          .select({ id: points.id, total: sql<number>`count(*) over ()`.mapWith(Number) })
          .from(points)
          .where(where)
          .orderBy(...order)
          .limit(maxIds)
        const topIds = matches.slice(0, limit).map((m) => m.id)
        const topRows = topIds.length ? await db.select().from(points).where(inArray(points.id, topIds)) : []
        const byId = new Map(topRows.map((r) => [r.id, toPoint(r)]))
        return {
          ids: matches.map((m) => m.id),
          total: matches[0]?.total ?? 0,
          top: topIds.flatMap((id) => byId.get(id) ?? []),
        }
      },
      async tags({ audience }) {
        const tag = sql<string>`t.tag`
        const rows = await db
          .select({ tag, count: count() })
          .from(sql`${points}, unnest(${points.tags}) as t(tag)`)
          .where(and(listedPoints(audience), notGuestbook))
          .groupBy(tag)
          .orderBy(desc(count()), asc(tag))
        return rows
      },
      async page(opts) {
        const { limit, offset } = pageBounds(opts)
        const where = pointFilters(opts)
        // Two queries: a window count would make Postgres read every match before the limit.
        // `nulls last` matches points_updated_at_idx, so the first pages read it in order.
        const [rows, [{ total }]] = await Promise.all([
          db
            .select()
            .from(points)
            .where(where)
            .orderBy(...pageOrder(opts.sort))
            .limit(limit)
            .offset(offset),
          db.select({ total: count() }).from(points).where(where),
        ])
        const ids = rows.map((r) => r.id)
        const [counts, shown] = ids.length
          ? await Promise.all([
              db
                .select({ pointId: chapterPoints.pointId, n: countDistinct(chapters.storyId) })
                .from(chapterPoints)
                .innerJoin(chapters, eq(chapters.id, chapterPoints.chapterId))
                .innerJoin(stories, eq(stories.id, chapters.storyId))
                .where(and(inArray(chapterPoints.pointId, ids), visibleStories(opts.audience)))
                .groupBy(chapterPoints.pointId),
              db.select({ id: points.id }).from(points).where(and(inArray(points.id, ids), visiblePoints("public"))),
            ])
          : [[], []]
        const storyCount = new Map(counts.map((c) => [c.pointId, c.n]))
        const publicIds = new Set(shown.map((r) => r.id))
        return {
          rows: rows.map((r) => ({
            ...toPoint(r),
            storyCount: storyCount.get(r.id) ?? 0,
            isPublic: publicIds.has(r.id),
          })),
          total,
        }
      },
    },

    collections: {
      async list() {
        const storyCount = sql<number>`(select count(*) from ${stories} s where s.collection_id = ${outer("collections", "id")})`
        const pointCount = sql<number>`(
          select count(distinct cp.point_id) from ${chapterPoints} cp
          join ${chapters} ch on ch.id = cp.chapter_id
          join ${stories} s on s.id = ch.story_id
          where s.collection_id = ${outer("collections", "id")})`
        const rows = await db
          .select({ c: collections, storyCount: storyCount.mapWith(Number), pointCount: pointCount.mapWith(Number) })
          .from(collections)
          .orderBy(desc(collections.updatedAt), asc(collections.id))
        return rows.map((r): CollectionSummary => ({ ...toCollection(r.c), storyCount: r.storyCount, pointCount: r.pointCount }))
      },
      async get(id) {
        const [row] = await db.select().from(collections).where(eq(collections.id, id))
        return row ? toCollection(row) : null
      },
      async create(input) {
        const data = collectionInputSchema.parse(input)
        const ts = now().toISOString()
        const [row] = await db
          .insert(collections)
          .values(fromCollection({ ...data, id: newId("col"), createdAt: ts, updatedAt: ts }))
          .returning()
        return toCollection(row)
      },
      async update(id, input) {
        return db.transaction(async (tx) => {
          const [prev] = await tx.select().from(collections).where(eq(collections.id, id)).for("update")
          if (!prev) throw new NotFoundError("Collection", id)
          const data = collectionInputSchema.parse({ ...toCollection(prev), ...input })
          const [row] = await tx
            .update(collections)
            .set({ title: data.title, description: data.description, updatedAt: now() })
            .where(eq(collections.id, id))
            .returning()
          return toCollection(row)
        })
      },
      async delete(id) {
        // Stories, their chapters and chapter_points cascade; points stay.
        await db.delete(collections).where(eq(collections.id, id))
      },
    },

    stories: {
      async listByCollection(collectionId) {
        const rows = await db
          .select(storySummaryColumns())
          .from(stories)
          .where(eq(stories.collectionId, collectionId))
          .orderBy(desc(stories.updatedAt), asc(stories.id))
        return rows.map(toStorySummary)
      },
      async reviewQueue() {
        const rows = await db
          .select({ ...storySummaryColumns(), collectionTitle: collections.title, submittedByName: users.name })
          .from(stories)
          .innerJoin(collections, eq(collections.id, stories.collectionId))
          .leftJoin(users, eq(users.id, stories.submittedBy))
          .where(eq(stories.status, "in_review"))
          .orderBy(asc(stories.submittedAt), asc(stories.id))
        return rows.map((r) => ({
          ...toStorySummary(r),
          collectionTitle: r.collectionTitle,
          submittedByName: r.submittedByName,
        }))
      },
      async countInReview() {
        const [row] = await db.select({ n: count() }).from(stories).where(eq(stories.status, "in_review"))
        return row.n
      },
      async published({ limit, featuredFirst = false } = {}) {
        const { coverId, ...columns } = publishedStoryColumns()
        const query = db
          .select({ ...columns, coverId })
          .from(stories)
          .innerJoin(collections, eq(collections.id, stories.collectionId))
          .leftJoin(featuredStories, eq(featuredStories.storyId, stories.id))
          .where(and(visibleStories("public"), sql`${coverId} is not null`))
          // Published at its last review. Imported stories have none, so they come last, newest first.
          .orderBy(
            ...(featuredFirst ? [sql`${featuredStories.position} asc nulls last`] : []),
            sql`${stories.reviewedAt} desc nulls last`,
            desc(stories.createdAt),
            asc(stories.id),
          )
        const rows = await (limit === undefined ? query : query.limit(limit))
        const coverIds = rows.map((r) => r.coverId)
        const coverRows = coverIds.length ? await db.select().from(points).where(inArray(points.id, coverIds)) : []
        const covers = new Map(coverRows.map((r) => [r.id, toPoint(r)]))
        return rows.flatMap(({ coverId, startsAt, endsAt, ...story }): PublishedStory[] => {
          const cover = covers.get(coverId)
          // Gone if the point was deleted between the two reads.
          if (!cover) return []
          return [{ ...story, startsAt: toLocalDateTime(startsAt), endsAt: toLocalDateTime(endsAt), cover }]
        })
      },
      async featured() {
        return db
          .select({ id: stories.id, title: stories.title, status: stories.status, collectionTitle: collections.title })
          .from(featuredStories)
          .innerJoin(stories, eq(stories.id, featuredStories.storyId))
          .innerJoin(collections, eq(collections.id, stories.collectionId))
          .orderBy(asc(featuredStories.position))
      },
      async setFeatured(ids) {
        await db.transaction(async (tx) => {
          // One save at a time, so two admins' picks can't mix.
          await tx.execute(sql`lock table ${featuredStories} in share row exclusive mode`)
          if (ids.length) {
            const found = await tx.select({ id: stories.id }).from(stories).where(inArray(stories.id, ids))
            const missing = ids.find((id) => !found.some((s) => s.id === id))
            if (missing) throw new NotFoundError("Story", missing)
          }
          await tx.delete(featuredStories)
          if (ids.length) await tx.insert(featuredStories).values(ids.map((storyId, position) => ({ storyId, position })))
        })
      },
      async list({ audience }) {
        return db
          .select({ id: stories.id, title: stories.title, status: stories.status, collectionTitle: collections.title })
          .from(stories)
          .innerJoin(collections, eq(collections.id, stories.collectionId))
          .where(visibleStories(audience))
          .orderBy(asc(collections.title), asc(stories.title), asc(stories.id))
      },
      async get(id) {
        const [row] = await db.select().from(stories).where(eq(stories.id, id))
        return row ? toStory(row) : null
      },
      async getDetail(id, { audience }) {
        return storyDetail(db, id, audience)
      },
      async create(input, { createdBy = null, status = "draft" } = {}) {
        const data = storyInputSchema.parse(input)
        return db.transaction(async (tx) => {
          const [collection] = await tx
            .select({ id: collections.id })
            .from(collections)
            .where(eq(collections.id, data.collectionId))
          if (!collection) throw new NotFoundError("Collection", data.collectionId)
          const ts = now().toISOString()
          const [row] = await tx
            .insert(stories)
            .values(
              fromStory({
                ...data,
                id: newId("sty"),
                status,
                createdBy,
                submittedAt: null,
                submittedBy: null,
                reviewedAt: null,
                reviewedBy: null,
                reviewNote: null,
                heldAt: null,
                heldReason: null,
                createdAt: ts,
                updatedAt: ts,
              }),
            )
            .returning()
          // Every story starts with one empty chapter so the editor has somewhere to put points.
          await tx.insert(chapters).values({
            id: newId("ch"),
            storyId: row.id,
            position: 0,
            title: "Chapter 1",
            narrative: "",
            connection: "timeline",
            route: [],
            camera: null,
          })
          return toStory(row)
        })
      },
      async update(id, input) {
        return db.transaction(async (tx) => {
          const [prev] = await tx.select().from(stories).where(eq(stories.id, id)).for("update")
          if (!prev) throw new NotFoundError("Story", id)
          const data = storyInputSchema.parse({ ...toStory(prev), ...input, collectionId: prev.collectionId })
          const [row] = await tx
            .update(stories)
            .set({ title: data.title, summary: data.summary, updatedAt: now() })
            .where(eq(stories.id, id))
            .returning()
          return toStory(row)
        })
      },
      async delete(id) {
        await db.delete(stories).where(eq(stories.id, id))
      },
      async setHold(id, reason) {
        const [row] = await db.update(stories).set(holdValues(reason)).where(eq(stories.id, id)).returning()
        if (!row) throw new NotFoundError("Story", id)
        return toStory(row)
      },
      async submit(id, by) {
        return moveStory(
          id,
          {
            from: ["draft"],
            to: "in_review",
            set: { submittedAt: now(), submittedBy: by, ...noReview },
            refusal: "Only a draft can be submitted for review",
          },
          { action: "story.submit", by },
        )
      },
      async review(id, { approve, by, note }) {
        const reviewNote = note?.trim() || null
        return moveStory(
          id,
          {
            from: ["in_review"],
            to: approve ? "published" : "draft",
            set: { reviewedAt: now(), reviewedBy: by, reviewNote },
            refusal: "Only a story waiting for review can be approved or sent back",
          },
          { action: approve ? "story.approve" : "story.request_changes", by, note: reviewNote },
        )
      },
      async publish(id, by) {
        const at = now()
        return moveStory(
          id,
          {
            from: ["draft"],
            to: "published",
            set: { submittedAt: at, submittedBy: by, reviewedAt: at, reviewedBy: by, reviewNote: null },
            refusal: "Only a draft can be published directly",
          },
          { action: "story.publish", by },
        )
      },
      async withdraw(id, by) {
        return moveStory(
          id,
          { from: ["in_review", "published"], to: "draft", refusal: "Only a story in review or published can be withdrawn" },
          { action: "story.withdraw", by },
        )
      },
      async saveChapters(storyId, drafts) {
        const parsed = drafts.map((d) => chapterDraftSchema.parse(d))
        return db.transaction(async (tx) => {
          // Lock the story so two saves of the same story can't interleave.
          const [story] = await tx.select({ id: stories.id }).from(stories).where(eq(stories.id, storyId)).for("update")
          if (!story) throw new NotFoundError("Story", storyId)

          const wanted = [...new Set(parsed.flatMap((d) => d.points.map((p) => p.pointId)))]
          const existing = new Set(
            wanted.length
              ? (await tx.select({ id: points.id }).from(points).where(inArray(points.id, wanted))).map((r) => r.id)
              : [],
          )

          // chapter_points of the old chapters go with them (ON DELETE CASCADE).
          await tx.delete(chapters).where(eq(chapters.storyId, storyId))

          if (parsed.length) {
            await tx.insert(chapters).values(
              parsed.map((d, position) => ({
                id: d.id,
                storyId,
                position,
                title: d.title,
                narrative: d.narrative,
                connection: d.connection,
                route: d.connection === "path" ? d.route : [],
                camera: d.camera,
              })),
            )
            const members = parsed.flatMap((d) => {
              const seen = new Set<string>()
              return d.points
                .filter((p) => existing.has(p.pointId) && !seen.has(p.pointId) && seen.add(p.pointId))
                .map((p, position) => ({ chapterId: d.id, pointId: p.pointId, position, note: p.note }))
            })
            if (members.length) await tx.insert(chapterPoints).values(members)
          }

          await tx.update(stories).set({ updatedAt: now() }).where(eq(stories.id, storyId))
          return (await storyDetail(tx, storyId, "staff"))!
        })
      },
    },
    audit: {
      async record(entry) {
        return insertAudit(db, entry)
      },
      async forEntity(entityType, entityId) {
        const rows = await db
          .select({ entry: auditLog, actorName: users.name })
          .from(auditLog)
          .leftJoin(users, eq(users.id, auditLog.actorId))
          .where(and(eq(auditLog.entityType, entityType), eq(auditLog.entityId, entityId)))
          .orderBy(desc(auditLog.at), desc(auditLog.id))
        return rows.map((r) => toAuditEntry(r.entry, r.actorName))
      },
    },
    limits: {
      async hit(key, { max, windowSeconds }) {
        const at = now()
        const resetAt = new Date(at.getTime() + windowSeconds * 1000)
        // One statement: a new window if there's none or it has ended, otherwise one more hit.
        const expired = sql`${requestLimits.resetAt} <= ${at.toISOString()}`
        const [row] = await db
          .insert(requestLimits)
          .values({ key, count: 1, resetAt })
          .onConflictDoUpdate({
            target: requestLimits.key,
            set: {
              count: sql`case when ${expired} then 1 else ${requestLimits.count} + 1 end`,
              resetAt: sql`case when ${expired} then ${resetAt.toISOString()}::timestamptz else ${requestLimits.resetAt} end`,
            },
          })
          .returning()
        const retryAfterSeconds = Math.max(0, Math.ceil((row.resetAt.getTime() - at.getTime()) / 1000))
        return { allowed: row.count <= max, count: row.count, retryAfterSeconds }
      },
      async purgeExpired(before) {
        const rows = await db
          .delete(requestLimits)
          .where(sql`${requestLimits.resetAt} < ${before.toISOString()}`)
          .returning({ key: requestLimits.key })
        return rows.length
      },
    },
    jobs: {
      async claim(kinds, leaseSeconds) {
        const at = now()
        return db.transaction(async (tx) => {
          const leaseEnded = and(eq(jobs.status, "running"), lt(jobs.leaseUntil, at))
          // A worker that went away on the last attempt: give up rather than loop on a file that kills workers.
          const timedOut = await tx
            .update(jobs)
            .set({
              status: "failed",
              lastError: "The worker didn't finish in time",
              leaseToken: null,
              leaseUntil: null,
              updatedAt: at,
            })
            .where(and(inArray(jobs.kind, [...kinds]), leaseEnded, sql`${jobs.attempts} >= ${jobs.maxAttempts}`))
            .returning()
          const next = tx
            .select({ id: jobs.id })
            .from(jobs)
            .where(
              and(
                inArray(jobs.kind, [...kinds]),
                or(and(eq(jobs.status, "queued"), lte(jobs.runAfter, at)), leaseEnded),
              ),
            )
            .orderBy(asc(jobs.runAfter), asc(jobs.createdAt), asc(jobs.id))
            .limit(1)
            .for("update", { skipLocked: true })
          const [row] = await tx
            .update(jobs)
            .set({
              status: "running",
              attempts: sql`${jobs.attempts} + 1`,
              leaseToken: randomUUID(),
              leaseUntil: new Date(at.getTime() + leaseSeconds * 1000),
              updatedAt: at,
            })
            .where(inArray(jobs.id, next))
            .returning()
          return { job: row ? toJob(row) : null, timedOut: timedOut.map(toJob) }
        })
      },
      async get(id) {
        const [row] = await db.select().from(jobs).where(eq(jobs.id, id))
        return row ? toJob(row) : null
      },
      async complete(id, token) {
        const rows = await db
          .update(jobs)
          .set({ status: "done", leaseToken: null, leaseUntil: null, lastError: null, updatedAt: now() })
          .where(and(eq(jobs.id, id), eq(jobs.status, "running"), eq(jobs.leaseToken, token)))
          .returning({ id: jobs.id })
        return rows.length > 0
      },
      async fail(id, token, error, opts = {}) {
        const at = now()
        return db.transaction(async (tx) => {
          const [row] = await tx
            .select()
            .from(jobs)
            .where(and(eq(jobs.id, id), eq(jobs.status, "running"), eq(jobs.leaseToken, token)))
            .for("update")
          if (!row) return null
          const giveUp = opts.retry === false || row.attempts >= row.maxAttempts
          const [updated] = await tx
            .update(jobs)
            .set({
              status: giveUp ? "failed" : "queued",
              runAfter: giveUp ? row.runAfter : new Date(at.getTime() + retryDelayMs(row.attempts)),
              lastError: error.slice(0, 2000),
              leaseToken: null,
              leaseUntil: null,
              updatedAt: at,
            })
            .where(eq(jobs.id, id))
            .returning()
          return toJob(updated)
        })
      },
      async forPoint(pointId) {
        const rows = await db
          .select()
          .from(jobs)
          .where(sql`${jobs.payload} ->> 'pointId' = ${pointId}`)
          .orderBy(asc(jobs.createdAt), asc(jobs.id))
        return rows.map(toJob)
      },
      async purgeFinished(before) {
        const rows = await db
          .delete(jobs)
          .where(and(inArray(jobs.status, ["done", "failed"]), lt(jobs.updatedAt, before)))
          .returning({ id: jobs.id })
        return rows.length
      },
    },
    moderation: moderationRepository(db),
    vocab: {
      async issues() {
        return db.select().from(issues).orderBy(asc(issues.position), asc(issues.id))
      },
      async spaceTypes() {
        return db.select().from(spaceTypes).orderBy(asc(spaceTypes.position), asc(spaceTypes.id))
      },
      async upsert(vocab) {
        await db.transaction(async (tx) => {
          for (const rows of chunks(vocab.issues)) {
            await tx.insert(issues).values(rows).onConflictDoUpdate({ target: issues.id, set: excludedColumns(issues) })
          }
          for (const rows of chunks(vocab.spaceTypes)) {
            await tx
              .insert(spaceTypes)
              .values(rows)
              .onConflictDoUpdate({ target: spaceTypes.id, set: excludedColumns(spaceTypes) })
          }
        })
      },
    },
  }
}

/** Rows of a snapshot (`data/seed.json`, or an old json-driver `db.json`) → tables, in foreign-key order. Used by the seed script. */
/** A story's row plus its chapter and point counts and time span (`StorySummary`). */
function storySummaryColumns() {
  const storyPoints = sql`(
    select distinct cp.point_id from ${chapterPoints} cp
    join ${chapters} ch on ch.id = cp.chapter_id
    where ch.story_id = ${outer("stories", "id")})`
  return {
    s: stories,
    chapterCount: sql<number>`(select count(*) from ${chapters} ch where ch.story_id = ${outer("stories", "id")})`.mapWith(
      Number,
    ),
    pointCount: sql<number>`(select count(*) from ${storyPoints} sp)`.mapWith(Number),
    startsAt: sql<string | null>`(select ${localText(sql`min(p.captured_at)`)} from ${points} p where p.id in ${storyPoints})`,
    endsAt: sql<string | null>`(select ${localText(sql`max(p.captured_at)`)} from ${points} p where p.id in ${storyPoints})`,
  }
}

/** A story card's columns (`PublishedStory`), from the story's points the public can see. */
function publishedStoryColumns() {
  // `points` keeps its own name here: `usablePoint` refers to it.
  const from = sql`from ${chapterPoints} cp
    join ${chapters} ch on ch.id = cp.chapter_id
    join ${points} on "points"."id" = cp.point_id
    where ch.story_id = ${outer("stories", "id")} and ${usablePoint}`
  const has = (kind: MediaKind) => sql`"points"."media" @> ${JSON.stringify([{ kind }])}::jsonb`
  return {
    id: stories.id,
    title: stories.title,
    summary: stories.summary,
    collectionId: stories.collectionId,
    collectionTitle: collections.title,
    startsAt: sql<string | null>`(select ${localText(sql`min("points"."captured_at")`)} ${from})`,
    endsAt: sql<string | null>`(select ${localText(sql`max("points"."captured_at")`)} ${from})`,
    coverId: sql<string>`(select "points"."id" ${from}
      order by case when ${has("image")} then 0 when ${has("video")} then 1 else 2 end, ch.position, cp.position
      limit 1)`,
  }
}

const toStorySummary = (r: {
  s: typeof stories.$inferSelect
  chapterCount: number
  pointCount: number
  startsAt: string | null
  endsAt: string | null
}): StorySummary => ({
  ...toStory(r.s),
  chapterCount: r.chapterCount,
  pointCount: r.pointCount,
  startsAt: toLocalDateTime(r.startsAt),
  endsAt: toLocalDateTime(r.endsAt),
})

/** Rows in batches, to stay under Postgres's limit on parameters per statement. */
const chunks = <T>(rows: T[], size = 500) =>
  Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size))

/** Every column but the id, set from the row that conflicted (`insert … on conflict do update`). */
function excludedColumns(table: typeof issues | typeof spaceTypes) {
  const columns = getTableColumns(table)
  return Object.fromEntries(
    Object.entries(columns)
      .filter(([key]) => key !== "id")
      .map(([key, col]) => [key, sql.raw(`excluded."${col.name}"`)]),
  )
}

/** Refuse issues and file space types that don't exist (they're plain ids, not foreign keys). */
async function checkLabels(db: Db, point: Pick<StoredPoint, "issueIds" | "media">) {
  const issueIds = [...new Set(point.issueIds)]
  const spaceTypeIds = [...new Set(point.media.flatMap((m) => (m.spaceTypeId ? [m.spaceTypeId] : [])))]
  if (issueIds.length) {
    const found = new Set((await db.select({ id: issues.id }).from(issues).where(inArray(issues.id, issueIds))).map((r) => r.id))
    const missing = issueIds.find((id) => !found.has(id))
    if (missing) throw new NotFoundError("Issue", missing)
  }
  if (spaceTypeIds.length) {
    const found = new Set(
      (await db.select({ id: spaceTypes.id }).from(spaceTypes).where(inArray(spaceTypes.id, spaceTypeIds))).map((r) => r.id),
    )
    const missing = spaceTypeIds.find((id) => !found.has(id))
    if (missing) throw new NotFoundError("Space type", missing)
  }
}

/** Exported for ./moderation.ts. */
export async function insertAudit(db: Db, entry: AuditEntryInput): Promise<AuditEntry> {
  const [row] = await db
    .insert(auditLog)
    .values({
      id: newId("aud"),
      at: now(),
      actorId: entry.actorId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      note: entry.note?.trim() || null,
      details: entry.details ?? null,
    })
    .returning()
  const actor = entry.actorId
    ? (await db.select({ name: users.name }).from(users).where(eq(users.id, entry.actorId)))[0]
    : undefined
  return toAuditEntry(row, actor?.name ?? null)
}

const toAuditEntry = (r: typeof auditLog.$inferSelect, actorName: string | null): AuditEntry => ({
  id: r.id,
  at: r.at.toISOString(),
  actorId: r.actorId,
  actorName,
  action: r.action,
  entityType: r.entityType,
  entityId: r.entityId,
  note: r.note,
  details: r.details,
})

export async function insertSnapshot(
  db: Db,
  data: {
    points: StoredPoint[]
    collections: Parameters<typeof fromCollection>[0][]
    stories: Parameters<typeof fromStory>[0][]
    chapters: (typeof chapters.$inferInsert)[]
    chapterPoints: (typeof chapterPoints.$inferInsert)[]
  },
) {
  for (const rows of chunks(data.collections)) await db.insert(collections).values(rows.map(fromCollection))
  for (const rows of chunks(data.stories)) await db.insert(stories).values(rows.map(fromStory))
  for (const rows of chunks(data.points)) await db.insert(points).values(rows.map(fromPoint))
  for (const rows of chunks(data.chapters)) await db.insert(chapters).values(rows)
  for (const rows of chunks(data.chapterPoints)) await db.insert(chapterPoints).values(rows)
}

/** Empty every table (tests and `db:seed --reset`). */
export async function truncateAll(db: Db) {
  await db.execute(
    sql`truncate ${reports}, ${jobs}, ${auditLog}, ${chapterPoints}, ${chapters}, ${featuredStories}, ${stories}, ${collections}, ${points}`,
  )
}
