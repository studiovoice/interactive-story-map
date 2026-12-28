/**
 * Postgres tables. They mirror the zod schemas in `src/lib/domain/schema.ts` (and the arrays of a
 * snapshot, `src/lib/data/snapshot.ts`).
 *
 * After changing this file: `pnpm db:generate` writes a new migration to `drizzle/`,
 * `pnpm db:migrate` applies it. Not `server-only`: scripts and tests import it too.
 */
import { sql, type SQL } from "drizzle-orm"
import {
  boolean,
  check,
  doublePrecision,
  geometry,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  type AnyPgColumn,
} from "drizzle-orm/pg-core"
import {
  auditActions,
  auditEntityTypes,
  chapterConnections,
  locationPrecisions,
  pointSources,
  pointStatuses,
  processingStatuses,
  jobKinds,
  jobStatuses,
  reportReasons,
  reportStatuses,
  type JobPayload,
  textTypes,
  storyStatuses,
  timePrecisions,
  type Camera,
  type LngLat,
  type MediaAsset,
} from "../../domain/schema" // relative: drizzle-kit doesn't resolve the @/ alias
import { users } from "./auth-schema"

/** `CHECK (col IN (...))` from one of the domain's `as const` arrays. */
const oneOf = (col: AnyPgColumn, values: readonly string[]): SQL =>
  sql`${col} in (${sql.raw(values.map((v) => `'${v.replace(/'/g, "''")}'`).join(", "))})`

/** Real instants, read back as JS Dates (the mappers turn them into ISO strings). */
const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "date", precision: 3 }).notNull()

export const points = pgTable(
  "points",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    /** [lng, lat], SRID 4326. For obscured points this is the shifted center, never the true spot. */
    location: geometry("location", { type: "point", mode: "tuple", srid: 4326 }).$type<LngLat>().notNull(),
    locationPrecision: text("location_precision").$type<(typeof locationPrecisions)[number]>().notNull(),
    locationRadiusM: doublePrecision("location_radius_m"),
    placeName: text("place_name").notNull().default(""),
    /** Wall-clock time at the place, no zone (see `localDateTimeSchema`). */
    capturedAt: timestamp("captured_at", { withTimezone: false, mode: "string", precision: 0 }),
    timePrecision: text("time_precision").$type<(typeof timePrecisions)[number]>().notNull(),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    /**
     * `issues.id`s. An array like `tags` rather than a join table, so every point read stays one row;
     * the store checks the ids exist on write, and issue ids never change once used.
     */
    issueIds: text("issue_ids").array().notNull().default(sql`'{}'::text[]`),
    /** `staff` or `public`, set once at creation (see `pointSources`). */
    source: text("source").$type<(typeof pointSources)[number]>().notNull(),
    /**
     * The staff member who added it (Better Auth's `auth.users`), or null for public submissions and
     * older points. RESTRICT: a staff account with points can't be deleted; ban it instead.
     */
    createdBy: text("created_by").references(() => users.id, { onDelete: "restrict" }),
    /** The guestbook it was left in (lib/guestbook.ts); null for everything else. */
    guestbook: text("guestbook"),
    /** Workflow state (see `pointStatuses`). Public only when `accepted`, not held, and in a published story. */
    status: text("status").$type<(typeof pointStatuses)[number]>().notNull(),
    /** Set while held for moderation (a takedown); null otherwise. */
    heldAt: timestamp("held_at", { withTimezone: true, mode: "date", precision: 3 }),
    heldReason: text("held_reason"),
    /** The screening decision on a public submission (see `screeningSchema`); null until then. */
    screenedAt: timestamp("screened_at", { withTimezone: true, mode: "date", precision: 3 }),
    screenedBy: text("screened_by").references(() => users.id, { onDelete: "restrict" }),
    rejectedReason: text("rejected_reason"),
    textType: text("text_type").$type<(typeof textTypes)[number]>().notNull().default("description"),
    /** Where the text came from; each file's source is in `media`. */
    textSourceUrl: text("text_source_url"),
    /** Public submissions: files being processed, ready for screening, or failed. Staff points: ready. */
    processingStatus: text("processing_status").$type<(typeof processingStatuses)[number]>().notNull().default("ready"),
    /** Area names from reverse geocoding (domain `placeSchema`); null until looked up. */
    neighbourhood: text("neighbourhood"),
    city: text("city"),
    region: text("region"),
    country: text("country"),
    countryCode: text("country_code"),
    placeGeocodedAt: timestamp("place_geocoded_at", { withTimezone: true, mode: "date", precision: 3 }),
    termsVersion: text("terms_version"),
    termsAgreedAt: timestamp("terms_agreed_at", { withTimezone: true, mode: "date", precision: 3 }),
    /** Keyed hash of the submitter's IP (daily key); cleared after a few days by the cleanup route. */
    submitterHash: text("submitter_hash"),
    /**
     * The point's files, in display order (`MediaAsset`: kind, where the bytes are, space type…).
     * Kept on the point as jsonb, not a table of their own yet: every read gets a point and its files
     * in one row, and `points_media_idx` finds a file's point. Later, if per-file work needs it
     * (face-blurring jobs, a processing status per file, heavy per-file queries), move them to a
     * `media` table as in the data architecture: one row per entry, keyed by its existing id.
     */
    media: jsonb("media").$type<MediaAsset[]>().notNull().default(sql`'[]'::jsonb`),
    /**
     * Lower-cased title, description, place name and tags joined by U+001F, kept in sync by the
     * store. One trigram-indexed column makes `ILIKE '%q%'` search fast.
     */
    searchText: text("search_text").notNull().default(""),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
  },
  (t) => [
    index("points_location_idx").using("gist", t.location),
    index("points_search_text_idx").using("gin", t.searchText.op("gin_trgm_ops")),
    index("points_updated_at_idx").on(t.updatedAt.desc()),
    check("points_location_precision_check", oneOf(t.locationPrecision, locationPrecisions)),
    check("points_time_precision_check", oneOf(t.timePrecision, timePrecisions)),
    check("points_source_check", oneOf(t.source, pointSources)),
    check("points_status_check", oneOf(t.status, pointStatuses)),
    check("points_text_type_check", oneOf(t.textType, textTypes)),
    check("points_processing_status_check", oneOf(t.processingStatus, processingStatuses)),
    index("points_created_by_idx").on(t.createdBy),
    // The screening queue (oldest submitted first) and the purge (rejected, oldest decision first).
    index("points_status_created_idx").on(t.status, t.createdAt),
    // Finding the point a file belongs to (`media @> '[{"id": …}]'`), for the media route; also
    // serves the type filter (`media @> '[{"kind": …}]'`).
    index("points_media_idx").using("gin", sql`${t.media} jsonb_path_ops`),
    // The pool's issue filter (`issue_ids @> array[…]`).
    index("points_issue_ids_idx").using("gin", t.issueIds),
  ],
)

/** Issues points are labelled with (`Issue`), loaded from data/vocab/issues.csv by `pnpm db:vocab`. */
export const issues = pgTable("issues", {
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  lcshHeading: text("lcsh_heading"),
  lcshUri: text("lcsh_uri"),
  description: text("description").notNull().default(""),
  position: integer("position").notNull(),
})

/** Kinds of place a file shows (`SpaceType`), from data/vocab/space-types.csv. Files refer to them by id. */
export const spaceTypes = pgTable("space_types", {
  id: text("id").primaryKey(),
  term: text("term").notNull(),
  label: text("label").notNull(),
  group: text("group").notNull(),
  access: text("access").notNull().default(""),
  definition: text("definition").notNull().default(""),
  useNote: text("use_note").notNull().default(""),
  helpText: text("help_text").notNull().default(""),
  source: text("source").notNull(),
  sourceId: text("source_id"),
  uri: text("uri"),
  position: integer("position").notNull(),
})

export const collections = pgTable(
  "collections",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
  },
  (t) => [index("collections_updated_at_idx").on(t.updatedAt.desc())],
)

export const stories = pgTable(
  "stories",
  {
    id: text("id").primaryKey(),
    collectionId: text("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    status: text("status").$type<(typeof storyStatuses)[number]>().notNull(),
    /** The staff member who started it; null for older stories. RESTRICT: ban staff, don't delete them. */
    createdBy: text("created_by").references(() => users.id, { onDelete: "restrict" }),
    /** The last submission for review and the last review (see `storyStatuses`). */
    submittedAt: timestamp("submitted_at", { withTimezone: true, mode: "date", precision: 3 }),
    submittedBy: text("submitted_by").references(() => users.id, { onDelete: "restrict" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: "date", precision: 3 }),
    reviewedBy: text("reviewed_by").references(() => users.id, { onDelete: "restrict" }),
    reviewNote: text("review_note"),
    /** Set while held for moderation (a takedown); null otherwise. */
    heldAt: timestamp("held_at", { withTimezone: true, mode: "date", precision: 3 }),
    heldReason: text("held_reason"),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
  },
  (t) => [
    index("stories_collection_id_idx").on(t.collectionId),
    check("stories_status_check", oneOf(t.status, storyStatuses)),
    // The review queue: stories in review, oldest submission first.
    index("stories_status_submitted_at_idx").on(t.status, t.submittedAt),
  ],
)

/** Stories admins picked for the home page, in order. A pick the public can't see is skipped, not removed. */
export const featuredStories = pgTable("featured_stories", {
  storyId: text("story_id")
    .primaryKey()
    .references(() => stories.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
})

export const chapters = pgTable(
  "chapters",
  {
    id: text("id").primaryKey(),
    storyId: text("story_id")
      .notNull()
      .references(() => stories.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    title: text("title").notNull(),
    narrative: text("narrative").notNull().default(""),
    connection: text("connection").$type<(typeof chapterConnections)[number]>().notNull(),
    /** LineString coordinates; only used when connection = "path". */
    route: jsonb("route").$type<LngLat[]>().notNull().default(sql`'[]'::jsonb`),
    /** null = fit the chapter's points. */
    camera: jsonb("camera").$type<Camera>(),
  },
  (t) => [
    uniqueIndex("chapters_story_position_idx").on(t.storyId, t.position),
    check("chapters_connection_check", oneOf(t.connection, chapterConnections)),
  ],
)

export const chapterPoints = pgTable(
  "chapter_points",
  {
    chapterId: text("chapter_id")
      .notNull()
      .references(() => chapters.id, { onDelete: "cascade" }),
    pointId: text("point_id")
      .notNull()
      .references(() => points.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    note: text("note").notNull().default(""),
  },
  (t) => [primaryKey({ columns: [t.chapterId, t.pointId] }), index("chapter_points_point_id_idx").on(t.pointId)],
)

/**
 * Who did what, append-only. `entity_id` isn't a foreign key: entries stay when what they're
 * about is deleted. Actors are RESTRICT like everywhere else: ban staff, don't delete them.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    at: instant("at"),
    actorId: text("actor_id").references(() => users.id, { onDelete: "restrict" }),
    action: text("action").$type<(typeof auditActions)[number]>().notNull(),
    entityType: text("entity_type").$type<(typeof auditEntityTypes)[number]>().notNull(),
    entityId: text("entity_id").notNull(),
    note: text("note"),
    details: jsonb("details").$type<Record<string, unknown>>(),
  },
  (t) => [
    check("audit_log_action_check", oneOf(t.action, auditActions)),
    check("audit_log_entity_type_check", oneOf(t.entityType, auditEntityTypes)),
    // An entity's history, newest first.
    index("audit_log_entity_idx").on(t.entityType, t.entityId, t.at),
    index("audit_log_at_idx").on(t.at),
  ],
)

/**
 * Counters for rate limits on public forms (submissions, later reports), one row per key and fixed
 * window: e.g. `submit:<ip hash>`. Kept in Postgres so limits hold across serverless instances.
 * Expired rows are deleted by the cleanup route.
 */
export const requestLimits = pgTable(
  "request_limits",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull(),
    resetAt: timestamp("reset_at", { withTimezone: true, mode: "date", precision: 3 }).notNull(),
  },
  (t) => [index("request_limits_reset_at_idx").on(t.resetAt)],
)

/**
 * Background jobs (lib/jobs): a worker claims the next due job with `for update skip locked`, so two
 * workers never take the same one. A claim is a lease: if the worker doesn't finish in time, the job
 * can be claimed again. Finished jobs are deleted by the cleanup route after a while.
 */
export const jobs = pgTable(
  "jobs",
  {
    id: text("id").primaryKey(),
    kind: text("kind").$type<(typeof jobKinds)[number]>().notNull(),
    payload: jsonb("payload").$type<JobPayload>().notNull(),
    status: text("status").$type<(typeof jobStatuses)[number]>().notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    runAfter: timestamp("run_after", { withTimezone: true, mode: "date", precision: 3 }).notNull().defaultNow(),
    leaseToken: text("lease_token"),
    leaseUntil: timestamp("lease_until", { withTimezone: true, mode: "date", precision: 3 }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date", precision: 3 }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date", precision: 3 }).notNull().defaultNow(),
  },
  (t) => [
    check("jobs_kind_check", oneOf(t.kind, jobKinds)),
    check("jobs_status_check", oneOf(t.status, jobStatuses)),
    // Claiming: the next due job of a kind.
    index("jobs_claim_idx").on(t.kind, t.status, t.runAfter),
    // A point's jobs (retrying its files).
    index("jobs_point_idx").on(sql`(${t.payload} ->> 'pointId')`),
  ],
)

/**
 * Reports about a point or a story (exactly one of `point_id`, `story_id`), deleted with it. Who
 * sent one is only kept as `reporter_key` (a hash of an anonymous cookie, or `staff:<id>`) and,
 * for a few days, the day's IP hash.
 */
export const reports = pgTable(
  "reports",
  {
    id: text("id").primaryKey(),
    pointId: text("point_id").references(() => points.id, { onDelete: "cascade" }),
    storyId: text("story_id").references(() => stories.id, { onDelete: "cascade" }),
    reason: text("reason").$type<(typeof reportReasons)[number]>().notNull(),
    /** The reason's severity when it was sent (the list may change). */
    severe: boolean("severe").notNull(),
    justification: text("justification").notNull(),
    reporterKey: text("reporter_key").notNull(),
    ipHash: text("ip_hash"),
    /** Looked like spam: kept, but never holds anything. */
    spam: boolean("spam").notNull().default(false),
    status: text("status").$type<(typeof reportStatuses)[number]>().notNull().default("open"),
    createdAt: instant("created_at"),
    closedAt: timestamp("closed_at", { withTimezone: true, mode: "date", precision: 3 }),
    closedBy: text("closed_by").references(() => users.id, { onDelete: "restrict" }),
  },
  (t) => [
    check("reports_target_check", sql`num_nonnulls(${t.pointId}, ${t.storyId}) = 1`),
    check("reports_reason_check", oneOf(t.reason, reportReasons)),
    check("reports_status_check", oneOf(t.status, reportStatuses)),
    // One report per item per person (nulls are distinct, so each index only covers its own kind).
    uniqueIndex("reports_point_reporter_idx").on(t.pointId, t.reporterKey),
    uniqueIndex("reports_story_reporter_idx").on(t.storyId, t.reporterKey),
    // The queue (open reports) and the purge (closed ones).
    index("reports_status_created_idx").on(t.status, t.createdAt),
    // Repeated text across reports (a spam sign).
    index("reports_created_at_idx").on(t.createdAt),
  ],
)

export const schema = { reports, jobs, requestLimits, points, collections, stories, chapters, chapterPoints, auditLog, issues, spaceTypes }
