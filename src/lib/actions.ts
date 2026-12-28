"use server"

/*
 * All mutations. Each action first checks that the viewer may do it (`requirePermission`; server
 * actions are public endpoints, so hiding a button is never enough), validates with the same zod
 * schemas the repositories use, talks to `store` only, and revalidates the whole app (data is
 * small; keeps every page fresh after any write).
 *
 * Who may do what: src/lib/auth/permissions.ts.
 */
import { isAPIError } from "better-auth/api"
import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import { after } from "next/server"
import { z } from "zod"
import { APP_NAME, createSignInLink, signInDelivery } from "@/lib/auth/config"
import { inviteEmail, sendEmail } from "@/lib/auth/email"
import { can, roleLabels, roleNames, type Permissions, type Role } from "@/lib/auth/permissions"
import { auth, AuthError, getViewer, requireFreshPermission, requirePermission, type Viewer } from "@/lib/auth/server"
import { store, NotFoundError, WorkflowError } from "@/lib/data"
import { afterSave, trueSpotPlace } from "@/lib/jobs/run"
import { spotShift } from "@/lib/submissions/shift"
import { canDeleteStory, canEditStory, editLockReason } from "@/lib/stories/workflow"
import { getStorage, mediaMaxBytes } from "@/lib/storage"
import {
  createMediaUpload as presignMediaUpload,
  deleteStoredMedia,
  MediaError,
  removedStorageKeys,
  saveWithStoredMedia,
  type MediaUpload,
  type MediaUploadRequest,
} from "@/lib/storage/media"
import {
  MAX_FEATURED_STORIES,
  chapterDraftSchema,
  collectionInputSchema,
  pointInputSchema,
  pointMetadataSchema,
  reportTargetTypes,
  storyInputSchema,
  type AuditAction,
  type ChapterDraft,
  type Collection,
  type CollectionInput,
  type Point,
  type PointInput,
  type PointMetadata,
  type Story,
  type StoryDetail,
  type StoryInput,
} from "@/lib/domain/schema"

export type ActionResult<T = undefined> =
  { ok: true; data: T } | { ok: false; error: string; fieldErrors?: Record<string, string[]> }

async function run<T>(fn: () => Promise<T>, { revalidate = true } = {}): Promise<ActionResult<T>> {
  try {
    const data = await fn()
    if (revalidate) revalidatePath("/", "layout")
    return { ok: true, data }
  } catch (err) {
    if (err instanceof z.ZodError) {
      return {
        ok: false,
        error: err.issues[0]?.message ?? "Some fields are invalid",
        fieldErrors: z.flattenError(err).fieldErrors as Record<string, string[]>,
      }
    }
    if (
      err instanceof NotFoundError ||
      err instanceof WorkflowError ||
      err instanceof MediaError ||
      err instanceof AuthError
    ) {
      return { ok: false, error: err.message }
    }
    // Better Auth's own refusals (e.g. "User already exists"), from the admin endpoints.
    if (isAPIError(err)) return { ok: false, error: err.body?.message ?? err.message }
    console.error(err)
    return { ok: false, error: "Something went wrong. Please try again." }
  }
}

/* ───────────── points ───────────── */

/** Points a staff member hides at one spot, new or edited, move alike, so together they don't give it away. */
const staffShift = (viewer: Viewer, p: Pick<Point, "location" | "locationPrecision" | "locationRadiusM">) =>
  p.locationPrecision === "obscured" ? spotShift(`staff:${viewer.id}`, p.location, p.locationRadiusM) : undefined

export async function createPoint(input: PointInput): Promise<ActionResult<Point>> {
  return run(async () => {
    const viewer = await requirePermission({ point: ["create"] })
    const data = pointInputSchema.parse(input)
    const place = await trueSpotPlace(data)
    const shift = staffShift(viewer, data)
    const point = await saveWithStoredMedia(getStorage(), mediaMaxBytes(), data.media, [], (media) =>
      store.points.create({ ...data, media }, { source: "staff", createdBy: viewer.id }, { place, shift }),
    )
    afterSave()
    return point
  })
}

/** Every field of a point, including its location and files. Admins only. */
export async function updatePoint(id: string, input: PointInput): Promise<ActionResult<Point>> {
  return run(async () => {
    const viewer = await requirePermission({ point: ["edit"] })
    const data = pointInputSchema.parse(input)
    const previous = await store.points.get(id)
    if (!previous) throw new NotFoundError("Point", id)
    const storage = getStorage()
    const place = await trueSpotPlace(data, previous)
    const point = await saveWithStoredMedia(storage, mediaMaxBytes(), data.media, previous.media, (media) =>
      store.points.update(id, { ...data, media }, { place, shift: staffShift(viewer, data) }),
    )
    // Only after the point no longer references them.
    await deleteStoredMedia(storage, removedStorageKeys(previous.media, point.media))
    afterSave()
    return point
  })
}

/**
 * Only a point's labels: tags, issues, time and time precision, and its files' space types. What
 * curators may change; everything else about the point stays as it is.
 */
export async function updatePointMetadata(id: string, input: PointMetadata): Promise<ActionResult<Point>> {
  return run(async () => {
    await requirePermission({ point: ["edit-metadata"] })
    const { spaceTypes, ...data } = pointMetadataSchema.parse(input)
    const previous = await store.points.get(id)
    if (!previous) throw new NotFoundError("Point", id)
    const unknown = Object.keys(spaceTypes).find((mediaId) => !previous.media.some((m) => m.id === mediaId))
    if (unknown) throw new NotFoundError("File", unknown)
    // Only the space type changes; the files themselves are admins' to edit.
    const media = previous.media.map((m) => {
      if (!(m.id in spaceTypes)) return m
      const spaceTypeId = spaceTypes[m.id]
      return { ...m, spaceTypeId: spaceTypeId ?? undefined }
    })
    return store.points.update(id, { ...data, media })
  })
}

export async function deletePoint(id: string): Promise<ActionResult> {
  return run(async () => {
    await requirePermission({ point: ["delete"] })
    const previous = await store.points.get(id)
    await store.points.delete(id)
    if (previous) await deleteStoredMedia(getStorage(), removedStorageKeys(previous.media, []))
    return undefined
  })
}

/* ───────────── media uploads ───────────── */

/**
 * Step 1 of an upload: check the file and get a presigned PUT to a `tmp/` key. The browser then PUTs
 * the file to `upload.url` and adds `asset` to the point; saving the point verifies the stored file
 * and moves it to `points/`.
 */
export async function createMediaUpload(input: MediaUploadRequest): Promise<ActionResult<MediaUpload>> {
  // Nothing changes until the point is saved, so no revalidation.
  return run(
    async () => {
      // Uploads are only for adding a point or editing its files.
      await requireAny([{ point: ["create"] }, { point: ["edit"] }])
      return presignMediaUpload(getStorage(), mediaMaxBytes(), input)
    },
    { revalidate: false },
  )
}

/* ───────────── screening public submissions ───────────── */
/*
 * Admins (`point: ["screen"]`) check each public submission is safe and usable before curators see
 * it: accept it into the pool, reject it with a reason (purged after 30 days), or delete it as spam.
 * Each takes several ids for bulk actions; points someone else already screened are skipped.
 */

const idsSchema = z.array(z.string().min(1)).min(1, "Choose at least one submission").max(100)

const screenSchema = z.discriminatedUnion("accept", [
  z.object({ accept: z.literal(true) }),
  z.object({ accept: z.literal(false), reason: z.string().trim().min(1, "Say why it's rejected").max(500) }),
])
export type ScreenInput = z.input<typeof screenSchema>

/** How many moved; the rest had already been screened by someone else. */
export type ScreenResult = { done: number; skipped: number }

export async function screenSubmissions(ids: string[], decision: ScreenInput): Promise<ActionResult<ScreenResult>> {
  return run(async () => {
    const viewer = await requirePermission({ point: ["screen"] })
    const list = idsSchema.parse(ids)
    const d = screenSchema.parse(decision)
    const moved = await store.points.screen(
      list,
      d.accept ? { accept: true, by: viewer.id } : { accept: false, by: viewer.id, reason: d.reason },
    )
    return { done: moved.length, skipped: list.length - moved.length }
  })
}

/** A rejected submission back into the queue, e.g. rejected by mistake. */
export async function restoreSubmission(id: string): Promise<ActionResult> {
  return run(async () => {
    const viewer = await requirePermission({ point: ["screen"] })
    await store.points.restore(id, viewer.id)
    return undefined
  })
}

/** Process a submission's files again after they failed (e.g. once the worker is fixed). */
export async function retrySubmissionProcessing(id: string): Promise<ActionResult<{ queued: number }>> {
  return run(async () => {
    await requirePermission({ point: ["screen"] })
    return { queued: await store.points.retryProcessing(id) }
  })
}

/** Spam: gone at once with its files, without the 30 days a rejection waits. Never touches the pool. */
export async function deleteSubmissions(ids: string[]): Promise<ActionResult<ScreenResult>> {
  return run(async () => {
    const viewer = await requirePermission({ point: ["screen"] })
    const list = idsSchema.parse(ids)
    const deleted = await store.points.deleteSubmissions(list, viewer.id, "Deleted as spam")
    await deleteStoredMedia(
      getStorage(),
      deleted.flatMap((p) => removedStorageKeys(p.media, [])),
    )
    return { done: deleted.length, skipped: list.length - deleted.length }
  })
}

/* ───────────── moderation ───────────── */

const targetSchema = z.object({ type: z.enum(reportTargetTypes), id: z.string().min(1).max(100) })
export type ModerationTarget = z.input<typeof targetSchema>

const moderationNote = z.string().trim().max(1000)
const decisionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("keep"), note: moderationNote.default("") }),
  z.object({ action: z.literal("fixed"), note: moderationNote.min(1, "Say what you changed") }),
  z.object({
    action: z.literal("remove"),
    note: moderationNote.min(1, "Say why it's removed"),
    deleteNow: z.boolean().default(false),
  }),
])
export type ModerationInput = z.input<typeof decisionSchema>

/**
 * A moderator's decision on a reported or held item (see `ModerationDecision`). A point deleted at
 * once takes its files with it.
 */
export async function decideModeration(target: ModerationTarget, decision: ModerationInput): Promise<ActionResult> {
  return run(async () => {
    const viewer = await requirePermission({ report: ["moderate"] })
    const t = targetSchema.parse(target)
    const d = decisionSchema.parse(decision)
    const { deleted } = await store.moderation.decide(t, { ...d, by: viewer.id })
    if (deleted) await deleteStoredMedia(getStorage(), removedStorageKeys(deleted.media, []))
    return undefined
  })
}

/** Take something down now, without a report (it joins the moderation queue). */
export async function holdContent(target: ModerationTarget, reason: string): Promise<ActionResult> {
  return run(async () => {
    const viewer = await requirePermission({ report: ["moderate"] })
    const t = targetSchema.parse(target)
    const why = z.string().trim().min(1, "Say why it's held").max(500).parse(reason)
    await store.moderation.hold(t, why, viewer.id)
    return undefined
  })
}

/* ───────────── collections ───────────── */

export async function createCollection(input: CollectionInput): Promise<ActionResult<Collection>> {
  return run(async () => {
    await requirePermission({ collection: ["create"] })
    return store.collections.create(collectionInputSchema.parse(input))
  })
}

export async function updateCollection(id: string, input: CollectionInput): Promise<ActionResult<Collection>> {
  return run(async () => {
    await requirePermission({ collection: ["edit"] })
    return store.collections.update(id, collectionInputSchema.parse(input))
  })
}

/**
 * Also deletes the collection's stories (never its points), so the viewer must be allowed to delete
 * each of them: for a curator, only a collection of their own drafts.
 */
export async function deleteCollection(id: string): Promise<ActionResult> {
  return run(async () => {
    const viewer = await requirePermission({ collection: ["delete"] })
    const stories = await store.stories.listByCollection(id)
    if (!stories.every((s) => canDeleteStory(viewer, s))) throw new AuthError("forbidden")
    await store.collections.delete(id)
    for (const s of stories) await recordStoryDelete(viewer, s, "Deleted with its collection")
    return undefined
  })
}

/* ───────────── stories ───────────── */

/** A new draft, started by the viewer. */
export async function createStory(input: StoryInput): Promise<ActionResult<Story>> {
  return run(async () => {
    const viewer = await requirePermission({ story: ["create"] })
    return store.stories.create(storyInputSchema.parse(input), { createdBy: viewer.id })
  })
}

export async function updateStory(id: string, input: Omit<StoryInput, "collectionId">): Promise<ActionResult<Story>> {
  return run(async () => {
    const data = storyInputSchema.omit({ collectionId: true }).parse(input)
    await requireStoryEdit(id)
    return store.stories.update(id, data)
  })
}

/** Save the editor's chapter list and the story's own fields in one go. */
export async function saveStory(
  id: string,
  input: { story: Omit<StoryInput, "collectionId">; chapters: ChapterDraft[] },
): Promise<ActionResult<StoryDetail>> {
  return run(async () => {
    const story = storyInputSchema.omit({ collectionId: true }).parse(input.story)
    const chapters = z.array(chapterDraftSchema).parse(input.chapters)
    await requireStoryEdit(id)
    await store.stories.update(id, story)
    return store.stories.saveChapters(id, chapters)
  })
}

/** Send a draft to the admins for review. It's locked until it's reviewed or withdrawn. */
export async function submitStory(id: string): Promise<ActionResult<Story>> {
  return run(async () => {
    const viewer = await requirePermission({ story: ["submit"] })
    return store.stories.submit(id, viewer.id)
  })
}

/** Approve (publish) a story waiting for review, or send it back to draft saying what to change. */
export async function reviewStory(
  id: string,
  input: { approve: boolean; note?: string },
): Promise<ActionResult<Story>> {
  return run(async () => {
    const viewer = await requirePermission({ story: ["review"] })
    const { approve, note } = z
      .object({ approve: z.boolean(), note: z.string().trim().max(2000).default("") })
      .refine((d) => d.approve || d.note, { message: "Say what needs to change", path: ["note"] })
      .parse(input)
    return store.stories.review(id, { approve, by: viewer.id, note: note || null })
  })
}

/** Publish a draft without review: admins' own stories. */
export async function publishStory(id: string): Promise<ActionResult<Story>> {
  return run(async () => {
    const viewer = await requirePermission({ story: ["review"] })
    return store.stories.publish(id, viewer.id)
  })
}

/** Take a story in review or published back to draft to edit it. A published story goes offline. */
export async function withdrawStory(id: string): Promise<ActionResult<Story>> {
  return run(async () => {
    const viewer = await requirePermission({ story: ["submit"] })
    return store.stories.withdraw(id, viewer.id)
  })
}

/** Admins delete any story; curators only drafts they started. */
export async function deleteStory(id: string): Promise<ActionResult> {
  return run(async () => {
    const viewer = await requireAny([{ story: ["delete"] }, { story: ["delete-own-draft"] }])
    const story = await store.stories.get(id)
    if (!story) throw new NotFoundError("Story", id)
    if (!canDeleteStory(viewer, story)) throw new AuthError("forbidden")
    await store.stories.delete(id)
    await recordStoryDelete(viewer, story)
    return undefined
  })
}

const featuredSchema = z
  .array(z.string())
  .max(MAX_FEATURED_STORIES, `Pick up to ${MAX_FEATURED_STORIES} stories`)
  .refine((ids) => new Set(ids).size === ids.length, "Each story can only be picked once")

/** The stories the home page shows first, in order. An empty list goes back to the latest ones. */
export async function setFeaturedStories(ids: string[]): Promise<ActionResult> {
  return run(async () => {
    await requirePermission({ story: ["feature"] })
    await store.stories.setFeatured(featuredSchema.parse(ids))
    return undefined
  })
}

/* ───────────── staff accounts ───────────── */
/*
 * Admins only, through Better Auth's admin endpoints (`auth.api`, which check the session's
 * permission again). Their HTTP routes are closed (src/lib/auth/config.ts), so these are the only
 * way in: each needs a fresh sign-in, refuses changes to your own account (so there's always an
 * admin left: the one acting), and is written to the audit log. Accounts are banned, never deleted:
 * points and stories keep pointing at who made them.
 */

const roleSchema = z.enum(roleNames as [Role, ...Role[]], { error: "Choose a role" })

const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter an email address")),
  name: z.string().trim().max(100, "Keep the name under 100 characters").optional(),
  role: roleSchema,
})
export type InviteInput = z.input<typeof inviteSchema>

/**
 * Creates a staff account and emails them where to sign in. In links mode (SIGN_IN_DELIVERY=links)
 * nothing is emailed: it returns a sign-in link for the admin to send them.
 */
export async function inviteUser(input: InviteInput): Promise<ActionResult<{ id: string; signInLink?: string }>> {
  return run(async () => {
    const viewer = await requireFreshPermission({ user: ["create", "set-role"] })
    const { email, name, role } = inviteSchema.parse(input)
    const requestHeaders = await headers()
    const { user } = await auth.api.createUser({
      body: { email, name: name || email.split("@")[0], role },
      headers: requestHeaders,
    })
    await recordUserChange(viewer, "user.invite", user.id, { email, role })

    const base = appBaseUrl(requestHeaders)
    if (signInDelivery() === "links") {
      const signInLink = await createSignInLink(auth, email, base)
      await recordUserChange(viewer, "user.sign_in_link", user.id, { email })
      return { id: user.id, signInLink }
    }
    const signInUrl = `${base}/sign-in?email=${encodeURIComponent(email)}`
    const article = role === "admin" ? "an" : "a"
    const message = inviteEmail(email, `${article} ${roleLabels[role].toLowerCase()}`, APP_NAME, signInUrl)
    // After the response, like sign-in codes; the account exists either way, so a failure is logged.
    after(sendEmail(message).catch((err) => console.error("Sending the invite failed:", err)))
    return { id: user.id }
  })
}

/**
 * Links mode only: a fresh one-time sign-in link for someone, to send them by chat. It signs in
 * whoever opens it, so it's as sensitive as inviting: fresh sign-in, logged, never for yourself
 * (use `pnpm admin:sign-in-link`) or a disabled account.
 */
export async function createUserSignInLink(id: string): Promise<ActionResult<{ signInLink: string }>> {
  return run(
    async () => {
      const viewer = await requireFreshPermission({ user: ["create"] })
      if (signInDelivery() !== "links")
        throw new WorkflowError("Sign-in codes are emailed; they can sign in at /sign-in.")
      const target = await requireOtherUser(viewer, id, "make a sign-in link for yourself here")
      if (target.banned) throw new WorkflowError("This account is disabled. Re-enable it first.")
      const signInLink = await createSignInLink(auth, target.email, appBaseUrl(await headers()))
      await recordUserChange(viewer, "user.sign_in_link", id, { email: target.email })
      return { signInLink }
    },
    { revalidate: false },
  )
}

function appBaseUrl(requestHeaders: Headers) {
  return process.env.BETTER_AUTH_URL ?? requestHeaders.get("origin") ?? ""
}

/** Takes effect on their next request: roles are read from the database each time (no cookie cache). */
export async function setUserRole(id: string, role: Role): Promise<ActionResult> {
  return run(async () => {
    const viewer = await requireFreshPermission({ user: ["set-role"] })
    const next = roleSchema.parse(role)
    const target = await requireOtherUser(viewer, id, "change your own role")
    if (target.role === next) return undefined
    await auth.api.setRole({ body: { userId: id, role: next }, headers: await headers() })
    await recordUserChange(viewer, "user.set_role", id, { email: target.email, from: target.role, to: next })
    return undefined
  })
}

/** Disables the account and ends all its sessions at once. */
export async function banUser(id: string, reason?: string): Promise<ActionResult> {
  return run(async () => {
    const viewer = await requireFreshPermission({ user: ["ban"] })
    const note =
      z.string().trim().max(500, "Keep the reason under 500 characters").optional().parse(reason) || undefined
    const target = await requireOtherUser(viewer, id, "disable your own account")
    await auth.api.banUser({ body: { userId: id, banReason: note }, headers: await headers() })
    await recordUserChange(viewer, "user.ban", id, { email: target.email }, note)
    return undefined
  })
}

export async function unbanUser(id: string): Promise<ActionResult> {
  return run(async () => {
    const viewer = await requireFreshPermission({ user: ["ban"] })
    const target = await requireOtherUser(viewer, id, "re-enable your own account")
    await auth.api.unbanUser({ body: { userId: id }, headers: await headers() })
    await recordUserChange(viewer, "user.unban", id, { email: target.email })
    return undefined
  })
}

/** Signs them out everywhere (a lost laptop). Not sensitive enough to need a fresh sign-in. */
export async function endUserSessions(id: string): Promise<ActionResult> {
  return run(async () => {
    const viewer = await requirePermission({ session: ["revoke"] })
    const target = await requireOtherUser(viewer, id, "end your own sessions here (sign out instead)")
    await auth.api.revokeUserSessions({ body: { userId: id }, headers: await headers() })
    await recordUserChange(viewer, "user.end_sessions", id, { email: target.email })
    return undefined
  })
}

/** The staff account `id`, which must not be the viewer's own. */
async function requireOtherUser(viewer: Viewer, id: string, what: string) {
  if (id === viewer.id) throw new WorkflowError(`You can't ${what}.`)
  const user = await auth.api.getUser({ query: { id }, headers: await headers() })
  if (!user) throw new NotFoundError("Staff member", id)
  return user
}

function recordUserChange(
  viewer: Viewer,
  action: Extract<AuditAction, `user.${string}`>,
  userId: string,
  details: Record<string, unknown>,
  note?: string,
) {
  return store.audit.record({ actorId: viewer.id, action, entityType: "user", entityId: userId, note, details })
}

type StoryRef = Pick<Story, "id" | "title" | "status"> & { createdBy?: string | null }

function recordStoryDelete(viewer: Viewer, story: StoryRef, note?: string) {
  return store.audit.record({
    actorId: viewer.id,
    action: "story.delete",
    entityType: "story",
    entityId: story.id,
    note,
    details: { title: story.title, status: story.status },
  })
}

/** Editing a story's text and chapters; see `canEditStory` for which statuses allow it. */
async function requireStoryEdit(id: string) {
  const viewer = await requirePermission({ story: ["edit"] })
  const current = await store.stories.get(id)
  if (!current) throw new NotFoundError("Story", id)
  if (!canEditStory(viewer, current)) throw new WorkflowError(editLockReason(current) ?? "This story can't be edited")
  return viewer
}

/** Like `requirePermission`, but any one of these sets of permissions is enough. */
async function requireAny(options: Permissions[]) {
  const viewer = await getViewer()
  if (!viewer) throw new AuthError("signed-out")
  if (!options.some((p) => can(viewer.role, p))) throw new AuthError("forbidden")
  return viewer
}
