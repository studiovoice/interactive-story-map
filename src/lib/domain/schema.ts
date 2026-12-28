/**
 * Domain model + validation.
 *
 * Hierarchy:
 *   Point       a single upload (photo, video, audio, note) at a place and time.
 *               Points live on their own and can be reused by any number of stories.
 *   Collection  a big umbrella project, e.g. a campaign or movement ("Spring Mobilization").
 *   Story       a sub-event inside a collection, e.g. "March over the Brooklyn Bridge".
 *   Chapter     an ordered section of a story. Groups points and says how they connect:
 *               `path` (a drawn route, e.g. a march) or `timeline` (just chronological).
 *
 * The shapes below are deliberately relational (chapters and chapter_points are their
 * own tables) so they map 1:1 onto Drizzle/Postgres tables later.
 */
import { z } from "zod"

export const idSchema = z.string().min(1)

/** [lng, lat] — GeoJSON order. */
export const lngLatSchema = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
export type LngLat = z.infer<typeof lngLatSchema>

/**
 * Wall-clock local time at the place where it happened, without an offset:
 * "2026-03-14T10:05" (seconds optional). All timeline math treats it as UTC so the
 * displayed time is always the local time of the event, whatever the viewer's zone.
 * Later: store `timestamptz` + an IANA `timezone` column instead.
 */
export const localDateTimeSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/, "Use YYYY-MM-DDTHH:mm")

/* ───────────────────────── Media ───────────────────────── */

export const mediaKinds = ["image", "video", "audio", "document"] as const
export const mediaKindSchema = z.enum(mediaKinds)
export type MediaKind = z.infer<typeof mediaKindSchema>

/**
 * A point holds at most this many files: one file per point keeps each contribution focused, and
 * makes it clear which file a point (and a story chapter using it) is about.
 */
export const MAX_POINT_FILES = 1

/**
 * What a point is, for filtering: the kind of its file, or `note` for a point without one. Points
 * have no type of their own (see lib/points/media.ts).
 */
export const pointTypes = [...mediaKinds, "note"] as const
export type PointType = (typeof pointTypes)[number]

/**
 * A file attached to a point. `source` says where the bytes live:
 * - `external`: a plain URL (works today, no storage needed)
 * - `storage`: an object in our bucket (S3/MinIO), addressed by `storageKey`;
 *   resolve it to a URL with `mediaUrl()` from `@/lib/storage/client`.
 */
/**
 * Where a file came from, as the submitter says: they took it, someone they know did, or they found
 * it online. Per file: one point can mix someone's own photo with a video found online, and rights,
 * credit and takedowns are about the file.
 */
export const sourcingTypes = ["own", "acquaintance", "online"] as const
export const sourcingTypeSchema = z.enum(sourcingTypes)
export type SourcingType = z.infer<typeof sourcingTypeSchema>

/** A link people can follow: http(s) only, so a stored link can never run script when clicked. */
export const webUrlSchema = z
  .url({ protocol: /^https?$/, error: "Enter a web address starting with http:// or https://" })
  .max(2000)

export const mediaAssetSchema = z.object({
  id: idSchema,
  kind: mediaKindSchema,
  source: z.enum(["external", "storage"]).default("external"),
  url: z.string().url().optional(),
  storageKey: z.string().optional(),
  fileName: z.string().optional(),
  mimeType: z.string().optional(),
  /** For video/audio. */
  durationSec: z.number().nonnegative().optional(),
  /** What kind of place the file shows (a `SpaceType` id), set when labelling. */
  spaceTypeId: idSchema.optional(),
  /** Where this file came from (see `sourcingTypes`); unset when not recorded. */
  sourcingType: sourcingTypeSchema.optional(),
  /** Where it was found or first published, to credit the source. */
  sourceUrl: webUrlSchema.optional(),
  /**
   * Set by file processing (lib/jobs): when hidden data (GPS, camera, names) was removed from the
   * stored file. Until then the public is never served it. Only the store sets it, never a form.
   */
  processedAt: z.string().optional(),
  /** A small JPEG preview made by processing (images and videos), next to the file. Store-set too. */
  thumbnailKey: z.string().optional(),
})
export type MediaAsset = z.infer<typeof mediaAssetSchema>

/* ───────────────────────── Points ───────────────────────── */

export const timePrecisions = ["exact", "approximate"] as const
export const timePrecisionSchema = z.enum(timePrecisions)
export type TimePrecision = z.infer<typeof timePrecisionSchema>

/**
 * How exact a point's location is:
 * - `exact`: the pin is where it happened.
 * - `approximate`: somewhere within `locationRadiusM` of the pin (the contributor isn't sure).
 * - `obscured`: deliberately blurred for safety. The server stores a randomly shifted center
 *   (see lib/location.ts); the true spot is never saved or sent to the browser.
 */
export const locationPrecisions = ["exact", "approximate", "obscured"] as const
export const locationPrecisionSchema = z.enum(locationPrecisions)
export type LocationPrecision = z.infer<typeof locationPrecisionSchema>

/** What the point's text is: a description of what happened, someone's testimony, or a quote. */
export const textTypes = ["description", "testimony", "quote"] as const
export const textTypeSchema = z.enum(textTypes)
export type TextType = z.infer<typeof textTypeSchema>

export const pointInputSchema = z.object({
  title: z.string().trim().min(1, "Give the point a title").max(200),
  description: z.string().trim().max(5000).default(""),
  location: lngLatSchema,
  locationPrecision: locationPrecisionSchema.default("exact"),
  /** Radius of the area in metres; null when the location is exact. */
  locationRadiusM: z.number().positive().max(50_000).nullable().default(null),
  placeName: z.string().trim().max(200).default(""),
  /** null when the time was not recorded. */
  capturedAt: localDateTimeSchema.nullable().default(null),
  timePrecision: timePrecisionSchema.default("exact"),
  tags: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  /** The issues it's about (`Issue` ids), set when labelling. Free `tags` stay alongside. */
  issueIds: z.array(idSchema).max(10).default([]),
  /**
   * The point's file, if any: a list of at most `MAX_POINT_FILES` (one), kept as a list so the
   * stored shape (a jsonb array) and file-by-file code (processing, storage) stay as they are.
   */
  media: z.array(mediaAssetSchema).max(MAX_POINT_FILES, "A point can hold one file").default([]),
  textType: textTypeSchema.default("description"),
  /**
   * Where the text came from, e.g. the article a quote is from; null for the submitter's own words.
   * Each file records its own source (`MediaAsset.sourcingType` / `sourceUrl`).
   */
  textSourceUrl: webUrlSchema.nullable().default(null),
})
export type PointInput = z.input<typeof pointInputSchema>

/**
 * The part of a point curators may change, its labels: tags, issues, when it happened, and each
 * file's space type (`spaceTypes`: media id → space type id, or null to clear). Everything is
 * required (no defaults), so a partial request can't quietly clear a field; other keys are dropped.
 * Files not in `spaceTypes` keep theirs.
 */
export const pointMetadataSchema = z.object({
  tags: pointInputSchema.shape.tags.unwrap(),
  issueIds: pointInputSchema.shape.issueIds.unwrap(),
  capturedAt: pointInputSchema.shape.capturedAt.unwrap(),
  timePrecision: pointInputSchema.shape.timePrecision.unwrap(),
  spaceTypes: z.record(idSchema, idSchema.nullable()),
})
export type PointMetadata = z.input<typeof pointMetadataSchema>

/**
 * Where a point came from, set once when it's created: `staff` (an admin or curator added it) or
 * `public` (an anonymous submission, once those exist).
 */
export const pointSources = ["staff", "public"] as const
export const pointSourceSchema = z.enum(pointSources)
export type PointSource = z.infer<typeof pointSourceSchema>

/**
 * Where a point is in the content workflow (docs/plans/submissions-curation-moderation.md):
 * - `submitted`: a public submission waiting for screening. Only admins see it.
 * - `accepted`: in the pool, for curators to use in stories. Staff-added points start here.
 * - `rejected`: turned down at screening or removed by a moderator; purged after a while.
 * A status never makes a point public on its own: only accepted points in a published story are.
 */
export const pointStatuses = ["submitted", "accepted", "rejected"] as const
export const pointStatusSchema = z.enum(pointStatuses)
export type PointStatus = z.infer<typeof pointStatusSchema>

/**
 * A takedown: set when something public is held for moderation (a report, or an admin), cleared
 * when a moderator restores it. Held points and stories aren't public, whatever their status.
 */
export const holdSchema = z.object({
  heldAt: z.string().nullable().default(null),
  heldReason: z.string().nullable().default(null),
})
export type Hold = z.infer<typeof holdSchema>

/**
 * The screening decision on a public submission: who accepted or rejected it and when, and why it
 * was rejected. All null for staff points and submissions still waiting. Restoring a rejected
 * submission clears them.
 */
export const screeningSchema = z.object({
  screenedAt: z.string().nullable().default(null),
  screenedBy: idSchema.nullable().default(null),
  rejectedReason: z.string().nullable().default(null),
})

/**
 * Where a point is, by name, from reverse geocoding its location (lib/geocoding). Not user input:
 * the store sets it after a save that moves the point. For an obscured point it's the true spot's
 * area (geocoded before the spot is shifted, so the spot itself is never stored), or, when that
 * wasn't possible, only city and up from the shifted center. Null when unknown.
 */
export const placeSchema = z.object({
  neighbourhood: z.string().nullable().default(null),
  city: z.string().nullable().default(null),
  region: z.string().nullable().default(null),
  country: z.string().nullable().default(null),
  /** ISO 3166-1 alpha-2, upper case ("US"). */
  countryCode: z.string().nullable().default(null),
})
export type Place = z.infer<typeof placeSchema>
export const NO_PLACE: Place = { neighbourhood: null, city: null, region: null, country: null, countryCode: null }

/**
 * Whether a public submission's files are ready: `processing` while metadata is stripped (and later
 * faces blurred, thumbnails made), then `ready`, or `failed`. Only `ready` submissions reach the
 * screening queue. Staff points and submissions without files are `ready` from the start.
 */
export const processingStatuses = ["processing", "ready", "failed"] as const
export const processingStatusSchema = z.enum(processingStatuses)
export type ProcessingStatus = z.infer<typeof processingStatusSchema>

/* ───────────────────────── Background jobs ───────────────────────── */

/**
 * Work for machines, queued in Postgres (see lib/jobs). `media.process` removes a stored file's
 * hidden data and makes its thumbnail; an outside worker claims it through /api/worker.
 * `point.geocode` names a point's area (`Place`); the app runs it itself (lib/jobs/app-jobs.ts).
 */
export const jobKinds = ["media.process", "point.geocode"] as const
export type JobKind = (typeof jobKinds)[number]
/** `queued` → `running` (leased to a worker) → `done`, or back to `queued` to retry, or `failed`. */
export const jobStatuses = ["queued", "running", "done", "failed"] as const
export type JobStatus = (typeof jobStatuses)[number]
export type MediaJobPayload = { pointId: string; mediaId: string }
export type GeocodeJobPayload = { pointId: string }
export type JobPayload = MediaJobPayload | GeocodeJobPayload

type JobFields = {
  id: string
  status: JobStatus
  /** Claims so far, including the current one. */
  attempts: number
  maxAttempts: number
  runAfter: string
  /** Proves which claim a worker holds; a worker whose lease ran out can't finish the job. */
  leaseToken: string | null
  leaseUntil: string | null
  lastError: string | null
  createdAt: string
  updatedAt: string
}
export type Job =
  | (JobFields & { kind: "media.process"; payload: MediaJobPayload })
  | (JobFields & { kind: "point.geocode"; payload: GeocodeJobPayload })

/**
 * Who made a point. Not user input: the server sets it from the session, or for a public submission
 * from the form: the terms version they agreed to, and a hash of their IP (see lib/submissions/ip.ts).
 */
export type PointOrigin =
  | { source: "staff"; createdBy: string | null }
  | { source: "public"; termsVersion: string; submitterHash?: string | null; guestbook?: string | null }

export const pointSchema = pointInputSchema.extend({
  id: idSchema,
  /** Not user input: set from `source` on create, then only by screening and moderation. */
  status: pointStatusSchema.default("accepted"),
  ...holdSchema.shape,
  ...screeningSchema.shape,
  processingStatus: processingStatusSchema.default("ready"),
  ...placeSchema.shape,
  /** When the place fields were last looked up; null until they are (and after the point moves). */
  placeGeocodedAt: z.string().nullable().default(null),
  /** The terms a public submitter agreed to, and when; null for staff points. */
  termsVersion: z.string().nullable().default(null),
  termsAgreedAt: z.string().nullable().default(null),
  /**
   * A keyed hash of the submitter's IP (key rotated daily), to spot several submissions from one
   * place on the same day. Cleared after a few days; never shown.
   */
  submitterHash: z.string().nullable().default(null),
  source: pointSourceSchema.default("staff"),
  /**
   * The guestbook it was left in (see lib/guestbook.ts), set once; null for everything else. Entries are
   * left out of maps, their search, tags and Browse: the public only sees them in a story.
   */
  guestbook: z.string().nullable().default(null),
  /** The staff member's user id; null for public submissions and points from before sign-in existed. */
  createdBy: idSchema.nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
})
/** A point as stored, with every field. What staff reads return. */
export type StoredPoint = z.infer<typeof pointSchema>

/**
 * Fields only staff see. Public responses (the map's point panel, search, story playback) leave
 * them out: who added a point, where it came from and its workflow state are internal. See
 * `toPublicPoint`.
 */
export const staffOnlyPointFields = [
  "source",
  "guestbook",
  "createdBy",
  "status",
  "heldAt",
  "heldReason",
  "screenedAt",
  "screenedBy",
  "rejectedReason",
  "processingStatus",
  "termsVersion",
  "termsAgreedAt",
  "submitterHash",
] as const
type StaffOnlyPointField = (typeof staffOnlyPointFields)[number]

/** A point as the UI gets it: complete for staff, without the staff-only fields for the public. */
export type Point = Omit<StoredPoint, StaffOnlyPointField> & Partial<Pick<StoredPoint, StaffOnlyPointField>>

/* ───────────────────────── Collections ───────────────────────── */

export const collectionInputSchema = z.object({
  title: z.string().trim().min(1, "Give the collection a title").max(200),
  description: z.string().trim().max(5000).default(""),
})
export type CollectionInput = z.input<typeof collectionInputSchema>

export const collectionSchema = collectionInputSchema.extend({
  id: idSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
})
export type Collection = z.infer<typeof collectionSchema>

/* ───────────────────────── Stories ───────────────────────── */

/**
 * Where a story is in review (docs/plans/submissions-curation-moderation.md):
 *   draft ──submit──► in_review ──approve──► published
 *     ▲                  │                      │
 *     └─request changes──┘                      │
 *     └──────────────withdraw / unpublish───────┘
 * Only the store's workflow methods move a story between them (see `StoryRepository`).
 */
export const storyStatuses = ["draft", "in_review", "published"] as const
export const storyStatusSchema = z.enum(storyStatuses)
export type StoryStatus = z.infer<typeof storyStatusSchema>

export const storyInputSchema = z.object({
  collectionId: idSchema,
  title: z.string().trim().min(1, "Give the story a title").max(200),
  summary: z.string().trim().max(5000).default(""),
})
export type StoryInput = z.input<typeof storyInputSchema>

export const storySchema = storyInputSchema.extend({
  id: idSchema,
  status: storyStatusSchema.default("draft"),
  /** The staff member who started it; null for stories from before review existed. */
  createdBy: idSchema.nullable().default(null),
  /** The last time it was submitted for review, and by whom. */
  submittedAt: z.string().nullable().default(null),
  submittedBy: idSchema.nullable().default(null),
  /** The last review (approved or changes requested), and by whom. */
  reviewedAt: z.string().nullable().default(null),
  reviewedBy: idSchema.nullable().default(null),
  /** Why changes were requested, or why it was taken offline; shown to the curator in the editor. */
  reviewNote: z.string().nullable().default(null),
  ...holdSchema.shape,
  createdAt: z.string(),
  updatedAt: z.string(),
})
/** A story as stored, with every field. What staff reads return. */
export type StoredStory = z.infer<typeof storySchema>

/** Fields only staff see: who wrote and reviewed it, review notes, holds. See `toPublicStory`. */
export const staffOnlyStoryFields = [
  "createdBy",
  "submittedAt",
  "submittedBy",
  "reviewedAt",
  "reviewedBy",
  "reviewNote",
  "heldAt",
  "heldReason",
] as const
type StaffOnlyStoryField = (typeof staffOnlyStoryFields)[number]

/** A story as the UI gets it: complete for staff, without the staff-only fields for the public. */
export type Story = Omit<StoredStory, StaffOnlyStoryField> & Partial<Pick<StoredStory, StaffOnlyStoryField>>

/* ───────────────────────── Chapters ───────────────────────── */

export const chapterConnections = ["timeline", "path"] as const
export const chapterConnectionSchema = z.enum(chapterConnections)
export type ChapterConnection = z.infer<typeof chapterConnectionSchema>

export const cameraSchema = z.object({
  center: lngLatSchema,
  zoom: z.number().min(0).max(24),
  bearing: z.number().default(0),
  pitch: z.number().min(0).max(85).default(45),
})
export type Camera = z.infer<typeof cameraSchema>

export const chapterSchema = z.object({
  id: idSchema,
  storyId: idSchema,
  position: z.number().int().nonnegative(),
  title: z.string().trim().max(200),
  narrative: z.string().trim().max(5000).default(""),
  connection: chapterConnectionSchema.default("timeline"),
  /** Only used when connection = "path". A LineString's coordinates. */
  route: z.array(lngLatSchema).default([]),
  /** null = fit the chapter's points automatically. */
  camera: cameraSchema.nullable().default(null),
})
export type Chapter = z.infer<typeof chapterSchema>

/** Join table: which points are in which chapter, in what order. */
export const chapterPointSchema = z.object({
  chapterId: idSchema,
  pointId: idSchema,
  position: z.number().int().nonnegative(),
  /** Optional editor's note shown with the point in playback ("Meanwhile, two blocks west…"). */
  note: z.string().trim().max(500).default(""),
})
export type ChapterPoint = z.infer<typeof chapterPointSchema>

/**
 * What the story editor saves in one go: the whole chapter list, in order.
 * `id` is kept for existing chapters so references stay stable.
 */
export const chapterDraftSchema = z.object({
  id: idSchema,
  title: z.string().trim().max(200),
  narrative: z.string().trim().max(5000).default(""),
  connection: chapterConnectionSchema.default("timeline"),
  route: z.array(lngLatSchema).default([]),
  camera: cameraSchema.nullable().default(null),
  points: z.array(z.object({ pointId: idSchema, note: z.string().trim().max(500).default("") })).default([]),
})
export type ChapterDraft = z.input<typeof chapterDraftSchema>

/* ───────────────────────── Composite read models ───────────────────────── */

export type ChapterWithPoints = Chapter & {
  points: (ChapterPoint & { point: Point })[]
}

export type StoryDetail = Story & {
  collection: Collection
  chapters: ChapterWithPoints[]
}

export type CollectionSummary = Collection & {
  storyCount: number
  pointCount: number
}

export type StorySummary = Story & {
  chapterCount: number
  pointCount: number
  /** Earliest / latest capturedAt of the story's points. */
  startsAt: string | null
  endsAt: string | null
}

/** A story in the admins' review queue. */
export type ReviewQueueItem = StorySummary & {
  collectionTitle: string
  /** Who submitted it, if they still have an account. */
  submittedByName: string | null
}

/** Where a point is used, for the "Part of a story" panel. */
export type PointUsage = {
  storyId: string
  storyTitle: string
  storyStatus: StoryStatus
  collectionId: string
  collectionTitle: string
  chapterId: string
  chapterIndex: number
  chapterTitle: string
}

/**
 * The few fields the map needs to draw a point. Pages that show many points send these
 * instead of full points; details are loaded when one is opened (`PointDetail`).
 */
export type MapPoint = Pick<Point, "id" | "title" | "location" | "locationPrecision" | "locationRadiusM"> & {
  /** The kind of each attached file, in order. A point's "type" is derived from these. */
  mediaKinds: MediaKind[]
  /** The public can see it: accepted, not held, and in a published story. Always true in public responses. */
  isPublic: boolean
}

/** A row of the points table: the point, how many stories use it, and whether the public can see it. */
export type PointListRow = Point & { storyCount: number; isPublic: boolean }

/** A tag and how many points have it. */
export type TagCount = { tag: string; count: number }

/** A story in a picker (e.g. the public list's story filter). */
export type StoryListItem = Pick<Story, "id" | "title" | "status"> & { collectionTitle: string }

/** A published story as a card (home page, /stories). Dates and cover only use points the public can see. */
export type PublishedStory = Pick<Story, "id" | "title" | "summary" | "collectionId"> & {
  collectionTitle: string
  /** Earliest / latest capturedAt of those points. */
  startsAt: string | null
  endsAt: string | null
  /** The first point with a photo, else with a video, else the first point. */
  cover: Point
}

/** How many stories the home page features, and so how many admins can pick. */
export const MAX_FEATURED_STORIES = 4

/** One page of the points table. `total` counts every match, not just this page. */
export type PointPage = { rows: PointListRow[]; total: number }

/** Everything the point details panel shows. */
export type PointDetail = {
  point: Point
  usage: PointUsage[]
  /** Who added it ("Public", a staff member's name, …). Only in responses to staff. */
  addedBy?: string
}

export type PointSearchResult = {
  /** Every matching point id (capped), for filtering the map. */
  ids: string[]
  /** How many points matched in total. */
  total: number
  /** The best few matches in full, closest to `near` first. */
  top: Point[]
}

/* ───────────────────────── Audit log ───────────────────────── */

/**
 * Staff decisions worth a record: who did what to which story, submission or staff account (later:
 * reports). Entries outlive what they're about, so a deleted story's history keeps its title in
 * `details`.
 */
export const auditActions = [
  "story.submit",
  "story.approve",
  "story.request_changes",
  "story.withdraw",
  "story.delete",
  "story.publish", // an admin's own draft, published without review
  "point.accept",
  "point.reject",
  "point.restore",
  "point.delete", // spam at screening, or purged 30 days after rejection
  "point.hold", // taken down for moderation: by reports (no actor) or an admin
  "point.release", // back up after moderation (kept, or fixed)
  "point.remove", // removed by a moderator: rejected (purged after 30 days) or deleted at once
  "story.hold",
  "story.release",
  "story.remove", // taken offline by a moderator: back to draft, with a note to its curators
  "user.invite",
  "user.set_role",
  "user.ban",
  "user.unban",
  "user.end_sessions",
  "user.sign_in_link", // an admin made a sign-in link for them (links mode: no email)
] as const
export type AuditAction = (typeof auditActions)[number]

export const auditEntityTypes = ["story", "point", "collection", "user"] as const
export type AuditEntityType = (typeof auditEntityTypes)[number]

export type AuditEntryInput = {
  /** The staff member; null for the public or the system. */
  actorId: string | null
  action: AuditAction
  entityType: AuditEntityType
  entityId: string
  /** Why, in their words: a review note, a takedown reason. */
  note?: string | null
  /** A little context, e.g. `{ title }`, so the entry still reads after the thing is gone. */
  details?: Record<string, unknown> | null
}

export type AuditEntry = Required<AuditEntryInput> & {
  id: string
  /** The actor's name, if they still have an account. */
  actorName: string | null
  at: string
}

/* ───────────────────────── Reports and moderation ───────────────────────── */

/**
 * Why someone reports a point or story. A first draft, to be replaced by the written content
 * guideline. Severe reasons hold (hide) the item on the first report; the rest once
 * `REPORT_HOLD_THRESHOLD` different people report it (see `ModerationRepository.report`).
 */
export const reportReasons = [
  "personal-info",
  "puts-at-risk",
  "sexual-or-minor",
  "threats",
  "harassment",
  "graphic",
  "misleading",
  "rights",
  "spam",
  "other",
] as const
export const reportReasonSchema = z.enum(reportReasons)
export type ReportReason = z.infer<typeof reportReasonSchema>

export const REPORT_REASONS: Record<ReportReason, { label: string; severe: boolean }> = {
  "personal-info": { label: "Shares personal information (doxxing)", severe: true },
  "puts-at-risk": { label: "Puts someone at risk (an identifiable person, where vulnerable people are)", severe: true },
  "sexual-or-minor": { label: "Sexual content, or involves a minor", severe: true },
  threats: { label: "Threats or incitement to violence", severe: true },
  harassment: { label: "Harassment or hate", severe: false },
  graphic: { label: "Graphic content without context", severe: false },
  misleading: { label: "False or misleading context", severe: false },
  rights: { label: "I own this, or I didn't agree to this (rights, consent)", severe: false },
  spam: { label: "Spam", severe: false },
  other: { label: "Something else", severe: false },
}

/** Different reporters (within `REPORT_HOLD_WINDOW_DAYS`) that hold an item for a standard reason. */
export const REPORT_HOLD_THRESHOLD = 3
/** For a reason a moderator already kept the item up for: more reports needed, severe ones too. */
export const REPORT_KEPT_THRESHOLD = 6
export const REPORT_HOLD_WINDOW_DAYS = 7

/**
 * - `open`: waiting for a moderator.
 * - `kept`: a moderator kept the item up. Later reports for the same reason need more people.
 * - `upheld`: the item was fixed or removed.
 */
export const reportStatuses = ["open", "kept", "upheld"] as const
export type ReportStatus = (typeof reportStatuses)[number]

export const reportTargetTypes = ["point", "story"] as const
export type ReportTarget = { type: (typeof reportTargetTypes)[number]; id: string }

export type ReportInput = {
  target: ReportTarget
  reason: ReportReason
  justification: string
  /**
   * Who reported, for "one report per item per person" and counting different people: a hash of
   * an anonymous cookie, or `staff:<user id>`. Never shown.
   */
  reporterKey: string
  /** The day's hash of their IP (a second check for "one per item"); cleared after a few days. */
  ipHash?: string | null
  /** The caller's spam checks flagged it: kept, but it never holds anything. */
  spam?: boolean
}

/** A report as moderators see it (without who sent it). */
export type Report = {
  id: string
  target: ReportTarget
  reason: ReportReason
  severe: boolean
  justification: string
  spam: boolean
  status: ReportStatus
  createdAt: string
  closedAt: string | null
  closedBy: string | null
}

export type ReportOutcome =
  /** Recorded; `held` when this report took the item down. */
  | { status: "recorded"; report: Report; held: boolean }
  /** This person already reported this item: nothing recorded. */
  | { status: "duplicate" }

/** One reported or held item in the moderation queue, with its open reports (newest first). */
export type ModerationItem = {
  target: ReportTarget
  title: string
  /** The point's or story's workflow status. */
  status: PointStatus | StoryStatus
  heldAt: string | null
  heldReason: string | null
  reports: Report[]
  /** An open severe report that isn't spam. */
  severe: boolean
  /** The oldest open report, or the hold if there are none. */
  since: string
}

/**
 * What a moderator decides about an item. Each closes its open reports, releases any hold and is
 * recorded in the audit log.
 * - `keep`: nothing wrong; reports closed as `kept` (more needed to hold it again for those reasons).
 * - `fixed`: the moderator fixed it (obscured the spot, removed a file, edited text); reports upheld.
 * - `remove`: a point is rejected (purged after 30 days), or deleted now with `deleteNow`; a story
 *   goes back to draft with `note` for its curators. Reports upheld.
 */
export type ModerationDecision = { by: string; note: string } & (
  { action: "keep" } | { action: "fixed" } | { action: "remove"; deleteNow?: boolean }
)

/* ───────────────────────── Vocabularies ───────────────────────── */

/**
 * The fixed lists points are labelled with, loaded from `data/vocab/*.csv` by `pnpm db:vocab`. Ids
 * are slugs of the label ("civil-rights", "bridges") and never change once used; points refer to them.
 */

/** What a point is about, mapped to a Library of Congress subject heading (except "Other"). */
export type Issue = {
  id: string
  label: string
  lcshHeading: string | null
  lcshUri: string | null
  /** When to use it. */
  description: string
  position: number
}

/** What kind of place a file shows, mostly from the Getty Art & Architecture Thesaurus. */
export type SpaceType = {
  id: string
  /** The thesaurus term, e.g. "bridges (built works)". */
  term: string
  /** For display, e.g. "Bridges". */
  label: string
  /** e.g. "Streets and transportation". */
  group: string
  /** e.g. "public", "private, open to public". */
  access: string
  definition: string
  /** Curators' notes: why the term was chosen, how to apply it. Reference only, not shown when labelling. */
  useNote: string
  /** Shown in the picker: what the type covers and which neighbouring type to use instead. */
  helpText: string
  /** "Getty AAT", or "VOICE" for our own terms. */
  source: string
  sourceId: string | null
  uri: string | null
  position: number
}
