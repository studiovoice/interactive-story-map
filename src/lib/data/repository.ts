/**
 * The persistence contract. UI code and server actions only talk to `DataStore`;
 * nothing outside `src/lib/data/drizzle/` knows how data is stored. The contract tests
 * (`src/lib/data/__tests__/contract.ts`) describe how any implementation must behave.
 */
import type {
  AuditEntityType,
  AuditEntry,
  AuditEntryInput,
  ChapterDraft,
  Issue,
  Job,
  JobKind,
  PublishedStory,
  Place,
  SpaceType,
  Collection,
  LngLat,
  MapPoint,
  ModerationDecision,
  ModerationItem,
  ReportInput,
  ReportOutcome,
  ReportTarget,
  PointDetail,
  PointPage,
  PointSearchResult,
  CollectionInput,
  CollectionSummary,
  Point,
  PointInput,
  PointOrigin,
  PointSource,
  PointStatus,
  ProcessingStatus,
  StoredPoint,
  PointType,
  ReviewQueueItem,
  StoredStory,
  StoryListItem,
  StoryStatus,
  TagCount,
  StoryDetail,
  StoryInput,
  StorySummary,
} from "@/lib/domain/schema"
import type { SpotShift } from "@/lib/location"

/**
 * Who a read is for. Required on every read that differs, so a new caller has to decide (no open
 * default). What doesn't match doesn't load, doesn't count and isn't listed.
 * - `public` (signed-out visitors): published stories that aren't held, and points that are
 *   accepted, not held and in at least one of those stories.
 * - `staff` (curators): every story; points once they're accepted (the pool and beyond), so
 *   unscreened and rejected submissions stay with screeners. A story's chapters still show every
 *   point in them.
 * - `screener` (staff who may screen submissions, `point: ["screen"]`): everything, but rejected
 *   points are left out of lists, searches and maps unless asked for by `status`.
 */
export type Audience = "public" | "staff" | "screener"
export type ReadOptions = { audience: Audience }

export interface PointRepository {
  list(): Promise<Point[]>
  get(id: string): Promise<Point | null>
  /**
   * `origin` says who made it (default: staff, creator unknown). Set by the server from the
   * session, never from user input. Public points start `submitted`, staff points `accepted`.
   * `update` never changes origin, status or holds. Both throw `NotFoundError` for an issue or a
   * file's space type that doesn't exist.
   */
  create(input: PointInput, origin?: PointOrigin, options?: PointSaveOptions): Promise<Point>
  update(id: string, input: Partial<PointInput>, options?: PointSaveOptions): Promise<Point>
  /**
   * Records the area names looked up for the point at `forLocation`, if it's still there ("moved"
   * otherwise: a newer lookup is queued). Not an edit: `updatedAt` stays.
   */
  setPlace(id: string, place: Place, forLocation: LngLat): Promise<"saved" | "moved" | "gone">
  /** Also removes the point from any chapters it is in. */
  delete(id: string): Promise<void>
  /**
   * Sets the status directly, for imports and tests; the app moves points with `screen` and
   * `restore`. Doesn't change `updatedAt`.
   */
  setStatus(id: string, status: PointStatus): Promise<Point>
  /**
   * Screening: submitted → accepted (into the pool) or → rejected (with a reason), recorded in the
   * audit log. Points that are no longer `submitted` (another screener got there first) or whose
   * files aren't processed yet are skipped, so it returns only the points it moved. Doesn't change
   * `updatedAt`.
   */
  screen(ids: string[], decision: ScreenDecision): Promise<StoredPoint[]>
  /** rejected → submitted: back in the screening queue, with the decision cleared. */
  restore(id: string, by: string): Promise<StoredPoint>
  /**
   * Deletes submissions (submitted or rejected) and records it; pool points are skipped, so spam
   * deletion can never remove curated content. Returns the deleted points, so their files can go too.
   */
  deleteSubmissions(ids: string[], by: string, note: string): Promise<StoredPoint[]>
  /** Deletes points rejected before `before` (the 30-day purge), recorded as the system. Returns them. */
  purgeRejected(before: Date): Promise<StoredPoint[]>
  /** Submissions waiting for screening (their files processed). */
  countSubmitted(): Promise<number>
  /** Forgets submitters' IP hashes on points created before `before`. Returns how many it cleared. */
  clearSubmitterHashes(before: Date): Promise<number>
  /** Hold for moderation (with a reason) or release (null). Doesn't change `updatedAt`. */
  setHold(id: string, reason: string | null): Promise<Point>
  /**
   * The id of the point that has the file with this media id, if the audience may see that point;
   * otherwise null. For the media route: a file is only served when its point is. The public also
   * needs the file processed (`processedAt`), so a file that may still hold GPS never reaches them.
   */
  mediaOwner(mediaId: string, opts: ReadOptions): Promise<string | null>
  /**
   * A file finished processing: records `processedAt` and its thumbnail, if the point still has that
   * file under `storageKey` ("gone" otherwise: removed or replaced meanwhile). A submission whose
   * files are now all processed becomes `ready` for screening.
   */
  mediaProcessed(
    pointId: string,
    mediaId: string,
    result: { storageKey: string; thumbnailKey: string | null },
  ): Promise<"saved" | "gone">
  /** A file couldn't be processed: a submission still `processing` becomes `failed`. */
  mediaFailed(pointId: string, mediaId: string): Promise<void>
  /**
   * Queues processing again for every stored file not processed yet; a submission goes back to
   * `processing` (from `failed`). Returns how many files were queued.
   */
  retryProcessing(id: string): Promise<number>
  /** Submissions waiting for their files, and those whose files failed. */
  processingCounts(): Promise<{ processing: number; failed: number }>
  /**
   * Lightweight rows for drawing points on a map.
   * Stage 2 (see README): takes a map tile / bbox and returns only the points (or clusters) in it.
   * `isPublic` is whether the public can see it, for any audience. `status` narrows staff reads (the pool: `accepted`).
   * `linkedId` is a point opened by its link: included even if it isn't listed, if the audience may see it.
   * Guestbook entries are never listed: they'd all sit on one spot.
   */
  mapList(opts: ReadOptions & { status?: PointStatus; linkedId?: string }): Promise<MapPoint[]>
  /** One point plus the stories that use it (only those the audience may see), for the details panel. */
  detail(id: string, opts: ReadOptions): Promise<PointDetail | null>
  /** The map's text search over title, description, place name and tags, among the points it lists. */
  search(opts: PointSearchOptions): Promise<PointSearchResult>
  /** Every tag on points the audience may see (guestbook entries aside), most used first (then A–Z). */
  tags(opts: ReadOptions): Promise<TagCount[]>
  /**
   * One page of points, most recently updated first, for the points table and the public list.
   * `q` matches like `search`; every filter given must match. A page past the end has no rows (but still the total). `storyCount` only counts
   * stories the audience may see.
   */
  page(opts: PointPageOptions): Promise<PointPage>
}

/**
 * A save that moves the point (a new point, or a new location) clears its place and queues a
 * `point.geocode` job, unless `place` is given: the area of the true spot, looked up by the caller
 * before an obscured point is shifted (the true spot is never stored, so a job couldn't).
 *
 * `shift` moves a newly obscured (or moved) point by a set amount instead of a random one (see
 * `spotShift`).
 */
export type PointSaveOptions = { place?: Place; shift?: SpotShift }

export type PointPageOptions = ReadOptions & {
  q?: string
  /** Only points from the public or from staff. */
  source?: PointSource
  /** Only guestbook entries (true), or everything but them (false). */
  guestbook?: boolean
  /** Only points this staff member added. */
  createdBy?: string
  /** Only points with every one of these tags (exact match). */
  tags?: string[]
  /**
   * Only points captured on or after / on or before this day ("YYYY-MM-DD", the local date where
   * it happened). Points without a time don't match either.
   */
  capturedFrom?: string
  capturedTo?: string
  /** Only points with a file of this kind, or (`note`) without files. */
  type?: PointType
  /**
   * Only points inside this box, [west, south, east, north] in degrees. `west > east` crosses the
   * antimeridian.
   */
  bbox?: [number, number, number, number]
  /** Only points in this story; no points if the audience may not see the story. */
  storyId?: string
  /** Only points in this workflow state (the pool: `accepted`). */
  status?: PointStatus
  /** Only submissions whose files are at this stage (the screening queue: `ready`). */
  processingStatus?: ProcessingStatus
  /**
   * `updated` (default): most recently updated first. `oldest`: oldest created first (the
   * screening queue). `screened`: most recent screening decision first (the Rejected tab).
   */
  sort?: "updated" | "oldest" | "screened"
  /** Only points labelled with this issue. */
  issueId?: string
  /** Only points with a file of this space type. */
  spaceTypeId?: string
  /** `unused`: in no story at all. `in-draft`: in at least one draft story. */
  usage?: PointUsageFilter
  /** Only points missing this label: no issue, no time, a file without a space type, or any of them. */
  missing?: MissingLabel
  /** 1-based. */
  page?: number
  pageSize?: number
}

export const pointUsageFilters = ["unused", "in-draft"] as const
export type PointUsageFilter = (typeof pointUsageFilters)[number]

export const missingLabels = ["any", "issues", "time", "space-type"] as const
export type MissingLabel = (typeof missingLabels)[number]

export const DEFAULT_PAGE_SIZE = 50

/** Clamp paging input to whole numbers ≥ 1. */
export function pageBounds({ page = 1, pageSize = DEFAULT_PAGE_SIZE }: Pick<PointPageOptions, "page" | "pageSize">) {
  const size = Math.max(1, Math.floor(pageSize) || DEFAULT_PAGE_SIZE)
  const n = Math.max(1, Math.floor(page) || 1)
  return { limit: size, offset: (n - 1) * size }
}

export type PointSearchOptions = ReadOptions & {
  q: string
  /** Rank `top` by distance from here (usually the map center). */
  near?: LngLat
  /** How many full points to return in `top`. */
  limit?: number
  /** Max ids to return. */
  maxIds?: number
}

export interface CollectionRepository {
  list(): Promise<CollectionSummary[]>
  get(id: string): Promise<Collection | null>
  create(input: CollectionInput): Promise<Collection>
  update(id: string, input: Partial<CollectionInput>): Promise<Collection>
  /** Cascades to the collection's stories and chapters (never to points). */
  delete(id: string): Promise<void>
}

export type ReviewDecision = { approve: boolean; by: string; note: string | null }

/** A screening decision on submissions: accept, or reject with a reason. */
export type ScreenDecision = { accept: true; by: string } | { accept: false; by: string; reason: string }

/**
 * Stories move draft → in_review → published, with `review` sending a story back to draft when
 * changes are needed and `withdraw` taking an in-review or published story back to draft for editing.
 * A move from any other status throws `WorkflowError`. Each move writes its audit entry in the
 * same transaction.
 */
export interface StoryRepository {
  listByCollection(collectionId: string): Promise<StorySummary[]>
  /** Stories waiting for review, oldest submission first. */
  reviewQueue(): Promise<ReviewQueueItem[]>
  countInReview(): Promise<number>
  /** Every story the audience may see, by collection then title. */
  list(opts: ReadOptions): Promise<StoryListItem[]>
  /**
   * Published stories, latest first; all of them without a `limit`. Always read as the public, whoever
   * is looking. Stories without a point the public can see are left out. `featuredFirst` puts the
   * admins' picks before the rest, in their order.
   */
  published(opts?: { limit?: number; featuredFirst?: boolean }): Promise<PublishedStory[]>
  /** The admins' picks for the home page, in order, including any the public can't see right now. */
  featured(): Promise<StoryListItem[]>
  /** Replaces the picks. Throws `NotFoundError` if a story is missing. */
  setFeatured(ids: string[]): Promise<void>
  get(id: string): Promise<StoredStory | null>
  /** The story with its chapters and points; null if it's missing or the audience may not see it (a draft, for the public). */
  getDetail(id: string, opts: ReadOptions): Promise<StoryDetail | null>
  /**
   * A new draft. `createdBy` is the staff member who started it (null for imported stories).
   * `status` is for imports and tests only; the app moves stories with the methods below.
   */
  create(input: StoryInput, options?: { createdBy?: string | null; status?: StoryStatus }): Promise<StoredStory>
  /** Title and summary; the status only changes through the moves below. */
  update(id: string, input: Partial<Omit<StoryInput, "collectionId">>): Promise<StoredStory>
  delete(id: string): Promise<void>
  /** Hold for moderation (with a reason) or release (null). Doesn't change `updatedAt`. */
  setHold(id: string, reason: string | null): Promise<StoredStory>
  /** draft → in_review. Clears the previous review. */
  submit(id: string, by: string): Promise<StoredStory>
  /** in_review → published (approve) or draft (changes needed, explained in `note`). */
  review(id: string, decision: ReviewDecision): Promise<StoredStory>
  /** draft → published without review: for reviewers' own stories. Counts as submitted and reviewed by `by`. */
  publish(id: string, by: string): Promise<StoredStory>
  /** in_review or published → draft, to edit it again. */
  withdraw(id: string, by: string): Promise<StoredStory>
  /** Replace the story's chapters (and their point memberships) with `chapters`, in order. */
  saveChapters(storyId: string, chapters: ChapterDraft[]): Promise<StoryDetail>
}

/**
 * Fixed-window counters for rate limits on public forms. `hit` counts one request for `key` and
 * says whether it's within `max` per `windowSeconds`; the window starts at the first hit. Atomic, so
 * concurrent requests can't both slip under the limit.
 */
export interface RequestLimitRepository {
  hit(key: string, limit: { max: number; windowSeconds: number }): Promise<RequestLimitResult>
  /** Deletes counters whose window ended before `before`. Returns how many. */
  purgeExpired(before: Date): Promise<number>
}

export type RequestLimitResult = { allowed: boolean; count: number; retryAfterSeconds: number }

/**
 * Background jobs (lib/jobs). Points queue `media.process` jobs themselves when they gain stored
 * files (in the same transaction), so a saved file is never left without one.
 */
export interface JobRepository {
  /**
   * Leases the next due job of these kinds for `leaseSeconds`: one that's queued and due, or running
   * with an ended lease (its worker went away). Jobs whose lease ended on their last attempt are
   * failed instead and returned as `timedOut`, for the caller to handle.
   */
  claim(kinds: readonly JobKind[], leaseSeconds: number): Promise<JobClaim>
  get(id: string): Promise<Job | null>
  /** Marks a running job done, if `token` still holds its lease. Returns whether it did. */
  complete(id: string, token: string): Promise<boolean>
  /**
   * A running job failed (if `token` holds its lease): back to `queued` with a growing delay, or
   * `failed` once out of attempts or when `retry` is false. Null when the lease was lost.
   */
  fail(id: string, token: string, error: string, opts?: { retry?: boolean }): Promise<Job | null>
  /** Jobs about this point, oldest first. */
  forPoint(pointId: string): Promise<Job[]>
  /** Deletes jobs that finished (`done` or `failed`) before `before`. Returns how many. */
  purgeFinished(before: Date): Promise<number>
}

export type JobClaim = { job: Job | null; timedOut: Job[] }

/**
 * Reports from the public (and staff) about points and stories, and moderators' decisions
 * (docs/plans/submissions-curation-moderation.md, "Reports and moderation").
 */
export interface ModerationRepository {
  /**
   * Records a report and holds the item when it should come down: at once for a severe reason, or
   * once `REPORT_HOLD_THRESHOLD` different people have open reports on it from the last
   * `REPORT_HOLD_WINDOW_DAYS` days. A reason a moderator kept the item up for needs
   * `REPORT_KEPT_THRESHOLD` people instead, severe or not. Spam (flagged by the caller, or the same
   * text as another report in the last day) is kept but never holds anything. "duplicate" when the
   * reporter (by key, or the day's IP hash) already reported this item. Throws `NotFoundError` if
   * the item doesn't exist. Doesn't check who may see it: the caller does.
   */
  report(input: ReportInput): Promise<ReportOutcome>
  /** Items with open reports or a hold: severe first, then oldest. */
  queue(): Promise<ModerationItem[]>
  /** How many items `queue` lists. */
  countQueue(): Promise<number>
  /**
   * An admin takes something down directly, without a report. Recorded. Throws `WorkflowError` for a
   * point that isn't accepted: screening decides about those.
   */
  hold(target: ReportTarget, reason: string, by: string): Promise<void>
  /**
   * Decides about an item (see `ModerationDecision`). Returns the point if it was deleted, so its
   * files can go too. Throws `NotFoundError` if the item doesn't exist.
   */
  decide(target: ReportTarget, decision: ModerationDecision): Promise<{ deleted: StoredPoint | null }>
  /** Forgets reporters' IP hashes on reports sent before `before`. Returns how many it cleared. */
  clearIpHashes(before: Date): Promise<number>
  /** Deletes reports closed before `before`. Returns how many. */
  purgeClosed(before: Date): Promise<number>
}

export interface AuditRepository {
  record(entry: AuditEntryInput): Promise<AuditEntry>
  /** Everything recorded about one thing, newest first. */
  forEntity(entityType: AuditEntityType, entityId: string): Promise<AuditEntry[]>
}

/** The fixed label lists (issues, space types), in their CSV order. */
export interface VocabRepository {
  issues(): Promise<Issue[]>
  spaceTypes(): Promise<SpaceType[]>
  /** Insert or update rows by id. Rows not listed are kept: points may still use them. */
  upsert(vocab: { issues: Issue[]; spaceTypes: SpaceType[] }): Promise<void>
}

export interface DataStore {
  points: PointRepository
  collections: CollectionRepository
  stories: StoryRepository
  audit: AuditRepository
  vocab: VocabRepository
  limits: RequestLimitRepository
  jobs: JobRepository
  moderation: ModerationRepository
}

export class NotFoundError extends Error {
  constructor(entity: string, id: string) {
    super(`${entity} ${id} not found`)
    this.name = "NotFoundError"
  }
}

/** A story (or later, a point) can't make that move from the status it's in. */
export class WorkflowError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "WorkflowError"
  }
}
