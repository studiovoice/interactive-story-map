"use server"

/*
 * All mutations. Each action first checks that the viewer may do it (`requirePermission`; server
 * actions are public endpoints, so hiding a button is never enough), validates with the same zod
 * schemas the repositories use, talks to `store` only, and revalidates the whole app (data is
 * small; keeps every page fresh after any write).
 *
 * Who may do what: src/lib/auth/permissions.ts.
 */
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { can, type Permissions } from "@/lib/auth/permissions"
import { AuthError, getViewer, requirePermission, type Viewer } from "@/lib/auth/server"
import { store, NotFoundError, WorkflowError } from "@/lib/data"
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
  chapterDraftSchema,
  collectionInputSchema,
  pointInputSchema,
  pointMetadataSchema,
  storyInputSchema,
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
    console.error(err)
    return { ok: false, error: "Something went wrong. Please try again." }
  }
}

/* ───────────── points ───────────── */

export async function createPoint(input: PointInput): Promise<ActionResult<Point>> {
  return run(async () => {
    const viewer = await requirePermission({ point: ["create"] })
    const data = pointInputSchema.parse(input)
    return saveWithStoredMedia(getStorage(), mediaMaxBytes(), data.media, [], (media) =>
      store.points.create({ ...data, media }, { source: "staff", createdBy: viewer.id }),
    )
  })
}

/** Every field of a point, including its location and files. Admins only. */
export async function updatePoint(id: string, input: PointInput): Promise<ActionResult<Point>> {
  return run(async () => {
    await requirePermission({ point: ["edit"] })
    const data = pointInputSchema.parse(input)
    const previous = await store.points.get(id)
    if (!previous) throw new NotFoundError("Point", id)
    const storage = getStorage()
    const point = await saveWithStoredMedia(storage, mediaMaxBytes(), data.media, previous.media, (media) =>
      store.points.update(id, { ...data, media }),
    )
    // Only after the point no longer references them.
    await deleteStoredMedia(storage, removedStorageKeys(previous.media, point.media))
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
