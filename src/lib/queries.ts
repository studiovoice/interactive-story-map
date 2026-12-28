import "server-only"

import { cache } from "react"
import { connection } from "next/server"
import { getAudience } from "@/lib/auth/server"
import { listStaff } from "@/lib/auth/staff"
import { staffLabels } from "@/lib/auth/staff-labels"
import { store } from "@/lib/data"
import { mediaProcessingEnabled } from "@/lib/jobs/config"
import type { PointPageOptions } from "@/lib/data/repository"
import { MAX_FEATURED_STORIES, type ModerationItem, type PublishedStory } from "@/lib/domain/schema"
import { toPublicPoint } from "@/lib/points/public"

/*
 * Read helpers for Server Components. `connection()` marks the read as request-time
 * (Postgres must never be baked into a prerender); `cache()` dedupes calls within one request.
 *
 * Reads that differ by viewer (draft stories) take the audience from the session here, so a page
 * can't forget it. They read the session cookie, so they're never shared across viewers.
 */

export const getPoint = cache(async (id: string) => {
  await connection()
  return store.points.get(id)
})

/** Lightweight rows for maps that show many points (see MapPoint). `linkedId`: a point opened by its link. */
export const getMapPoints = cache(async (linkedId?: string) => {
  await connection()
  return store.points.mapList({ audience: await getAudience(), linkedId })
})

/** One page of points (see `PointRepository.page`), for the staff table and the public list. */
export const getPointPage = cache(async (opts: Omit<PointPageOptions, "audience">) => {
  await connection()
  return store.points.page({ ...opts, audience: await getAudience() })
})

export const getCollections = cache(async () => {
  await connection()
  return store.collections.list()
})

export const getCollection = cache(async (id: string) => {
  await connection()
  return store.collections.get(id)
})

export const getStoriesByCollection = cache(async (collectionId: string) => {
  await connection()
  return store.stories.listByCollection(collectionId)
})

/** null for a missing story, and for a draft unless the viewer is staff. */
export const getStoryDetail = cache(async (id: string) => {
  await connection()
  return store.stories.getDetail(id, { audience: await getAudience() })
})

/** Tags on points the viewer may see, with their counts, for filter menus. */
export const getTags = cache(async () => {
  await connection()
  return store.points.tags({ audience: await getAudience() })
})

/** Stories the viewer may see (published ones for the public), for filter menus. */
export const getStoryList = cache(async () => {
  await connection()
  return store.stories.list({ audience: await getAudience() })
})

/**
 * Every published story as a card, latest first. The same for everyone (staff too), so it has no
 * audience; the covers lose their staff-only fields.
 */
export const getPublishedStories = cache(async () => {
  await connection()
  return withPublicCovers(await store.stories.published())
})

/** The home page's stories: the admins' picks, then the latest in any spots left. */
export const getHomeStories = cache(async () => {
  await connection()
  return withPublicCovers(await store.stories.published({ limit: MAX_FEATURED_STORIES, featuredFirst: true }))
})

const withPublicCovers = (stories: PublishedStory[]) => stories.map((s) => ({ ...s, cover: toPublicPoint(s.cover) }))

/* Staff-only reads: the page checks the viewer's permission before calling these. */

/** The admins' picks for the home page, to edit them. */
export const getFeaturedPicks = cache(async () => {
  await connection()
  return store.stories.featured()
})

/** Stories waiting for review, oldest submission first. */
export const getReviewQueue = cache(async () => {
  await connection()
  return store.stories.reviewQueue()
})

export const getReviewCount = cache(async () => {
  await connection()
  return store.stories.countInReview()
})

/** Public submissions waiting for screening, for the Review badge. Screeners only. */
export const getSubmissionCount = cache(async () => {
  await connection()
  return store.points.countSubmitted()
})

export const SUBMISSIONS_PAGE_SIZE = 20

/**
 * One page of the screening queue (`waiting`: oldest first) or of rejected submissions (newest
 * decision first). Reads as a screener, so check `point: ["screen"]` before calling.
 */
export const getSubmissions = cache(async (tab: "waiting" | "rejected", page: number) => {
  await connection()
  return store.points.page({
    audience: "screener",
    status: tab === "waiting" ? "submitted" : "rejected",
    // Waiting: only once their files are processed (metadata stripped).
    processingStatus: tab === "waiting" ? "ready" : undefined,
    sort: tab === "waiting" ? "oldest" : "screened",
    page,
    pageSize: SUBMISSIONS_PAGE_SIZE,
  })
})

/**
 * Submissions not in the queue because of their files: still processing, and failed (oldest first, at
 * most a page each), and whether processing is on at all. Reads as a screener.
 */
export const getSubmissionProcessing = cache(async () => {
  await connection()
  const list = (processingStatus: "processing" | "failed") =>
    store.points.page({
      audience: "screener",
      status: "submitted",
      processingStatus,
      sort: "oldest",
      page: 1,
      pageSize: SUBMISSIONS_PAGE_SIZE,
    })
  const [counts, processing, failed] = await Promise.all([
    store.points.processingCounts(),
    list("processing"),
    list("failed"),
  ])
  return {
    ...counts,
    processingRows: processing.rows,
    failedRows: failed.rows,
    enabled: mediaProcessingEnabled(),
  }
})

/** A story's audit log (submissions, reviews, withdrawals), newest first. */
/** The moderation queue (severe first, then oldest). Check `report: ["moderate"]` before calling. */
export const getModerationQueue = cache(async (): Promise<ModerationItem[]> => {
  await connection()
  return store.moderation.queue()
})

/** Items with open reports or holds, for the Review badge. Moderators only. */
export const getModerationCount = cache(async () => {
  await connection()
  return store.moderation.countQueue()
})

/**
 * Whether a story the viewer can't see was taken down for moderation (published and held), so its
 * page can say it's under review rather than "not found". Says nothing about drafts.
 */
export const isStoryHeld = cache(async (id: string) => {
  await connection()
  const story = await store.stories.get(id)
  return !!story && story.status === "published" && story.heldAt !== null
})

/** For staff: it names who did what. */
export const getStoryHistory = cache(async (storyId: string) => {
  await connection()
  const [history, staff] = await Promise.all([store.audit.forEntity("story", storyId), listStaff()])
  const labels = staffLabels(staff)
  return history.map((e) => ({ ...e, actorName: (e.actorId && labels.get(e.actorId)) || e.actorName }))
})

/** The label lists (issues, space types), for labelling forms and filters. */
export const getVocab = cache(async () => {
  await connection()
  const [issues, spaceTypes] = await Promise.all([store.vocab.issues(), store.vocab.spaceTypes()])
  return { issues, spaceTypes }
})

/** The pool (accepted points) as light map rows, for the story editor's map. Staff only. */
export const getPoolMapPoints = cache(async () => {
  await connection()
  return store.points.mapList({ audience: "staff", status: "accepted" })
})
