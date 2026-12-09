import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { StoreHarness } from "@/lib/data/__tests__/contract"
import { pgliteHarness } from "@/lib/data/__tests__/pg-harness"
import type { Job } from "@/lib/domain/schema"
import type { StorageProvider } from "@/lib/storage"
import {
  BadResultError,
  claimMediaJob,
  completeMediaJob,
  failMediaJob,
  FileGoneError,
  LeaseLostError,
  mediaJobUploads,
  type MediaJobDeps,
} from "../media"

/** A bucket in memory: PUTs land when `put()` is called, as a worker would upload. */
function fakeBucket() {
  const objects: Record<string, { size: number; contentType: string }> = {}
  const storage = {
    name: "fake",
    canUpload: true,
    createUpload: vi.fn(async ({ storageKey, mimeType }: { storageKey: string; mimeType: string; size: number }) => ({
      url: `https://bucket.test/${storageKey}?put`,
      method: "PUT" as const,
      headers: { "Content-Type": mimeType },
      expiresIn: 600,
    })),
    getReadUrl: vi.fn(async (k: string) => `https://bucket.test/${k}?get`),
    head: vi.fn(async (k: string) => objects[k] ?? null),
    copy: vi.fn(async () => {}),
    delete: vi.fn(async (k: string) => {
      delete objects[k]
    }),
  } satisfies StorageProvider
  const put = (key: string, contentType = "image/jpeg") => (objects[key] = { size: 10, contentType })
  return { storage, put }
}

/** A point's file jobs (each save also queues a place lookup). */
let mediaJobs: (pointId: string) => Promise<Job[]>

const photo = (id: string) => ({
  id,
  kind: "image" as const,
  source: "storage" as const,
  storageKey: `points/${id}/image.jpg`,
  mimeType: "image/jpeg",
})

describe("media.process jobs (the worker routes' logic)", () => {
  let h: StoreHarness
  let deps: MediaJobDeps
  let bucket: ReturnType<typeof fakeBucket>

  beforeAll(async () => {
    h = await pgliteHarness()
    mediaJobs = async (id) => (await h.store.jobs.forPoint(id)).filter((j) => j.kind === "media.process")
  })
  beforeEach(async () => {
    await h.reset()
    bucket = fakeBucket()
    deps = { store: h.store, storage: bucket.storage, maxBytes: 1000 }
  })
  afterAll(async () => {
    await h.close?.()
  })

  const submission = (...ids: string[]) =>
    h.store.points.create(
      { title: "Sent in", location: [0, 0], media: ids.map(photo) },
      { source: "public", termsVersion: "t" },
    )

  it("runs a file through claim → uploads → complete, and readies the submission", async () => {
    const p = await submission("med_photo0000000")
    const claimed = (await claimMediaJob(deps))!
    expect(claimed.file).toEqual({
      mediaId: "med_photo0000000",
      kind: "image",
      mimeType: "image/jpeg",
      fileName: "image.jpg",
      downloadUrl: "https://bucket.test/points/med_photo0000000/image.jpg?get",
    })
    expect(await claimMediaJob(deps)).toBeNull()

    const puts = await mediaJobUploads(deps, claimed.job.id, {
      token: claimed.job.token,
      file: { size: 9 },
      thumbnail: { size: 5 },
    })
    // The cleaned file replaces the stored one, with its type; the thumbnail goes next to it.
    expect(puts.file?.url).toBe("https://bucket.test/points/med_photo0000000/image.jpg?put")
    expect(puts.file?.headers).toEqual({ "Content-Type": "image/jpeg" })
    expect(puts.thumbnail?.url).toBe("https://bucket.test/points/med_photo0000000/thumb.jpg?put")

    // Claiming a thumbnail that wasn't uploaded is refused, and saves nothing.
    bucket.put("points/med_photo0000000/image.jpg")
    await expect(
      completeMediaJob(deps, claimed.job.id, { token: claimed.job.token, cleaned: true, thumbnail: true }),
    ).rejects.toBeInstanceOf(BadResultError)
    expect((await h.store.points.get(p.id))!.processingStatus).toBe("processing")

    bucket.put("points/med_photo0000000/thumb.jpg")
    await completeMediaJob(deps, claimed.job.id, { token: claimed.job.token, cleaned: true, thumbnail: true })
    const done = (await h.store.points.get(p.id))!
    expect(done.processingStatus).toBe("ready")
    expect(done.media[0]).toMatchObject({ thumbnailKey: "points/med_photo0000000/thumb.jpg" })
    expect(done.media[0].processedAt).toBeTruthy()
    expect((await h.store.jobs.get(claimed.job.id))!.status).toBe("done")
  })

  it("refuses a worker that doesn't hold the job", async () => {
    await submission("med_photo0000000")
    const claimed = (await claimMediaJob(deps))!
    const wrong = { token: "someone-else", cleaned: false, thumbnail: false }
    await expect(completeMediaJob(deps, claimed.job.id, wrong)).rejects.toBeInstanceOf(LeaseLostError)
    await expect(mediaJobUploads(deps, claimed.job.id, { token: "x" })).rejects.toBeInstanceOf(LeaseLostError)
    await expect(failMediaJob(deps, claimed.job.id, { token: "x", error: "e" })).rejects.toBeInstanceOf(LeaseLostError)
    await expect(mediaJobUploads(deps, "job_missing", { token: "x" })).rejects.toBeInstanceOf(LeaseLostError)
  })

  it("closes the job when the file left its point while the worker was busy", async () => {
    const p = await submission("med_photo0000000", "med_other0000000")
    const claimed = (await claimMediaJob(deps))!
    const kept = p.media.filter((m) => m.id !== claimed.file.mediaId)
    await h.store.points.update(p.id, { media: kept })
    await expect(
      mediaJobUploads(deps, claimed.job.id, { token: claimed.job.token, file: { size: 1 } }),
    ).rejects.toBeInstanceOf(FileGoneError)
    expect((await h.store.jobs.get(claimed.job.id))!.status).toBe("done")
  })

  it("skips jobs whose point was deleted", async () => {
    const gone = await submission("med_gone00000000")
    await h.store.points.delete(gone.id)
    const p = await submission("med_photo0000000")
    const claimed = (await claimMediaJob(deps))!
    expect(claimed.file.mediaId).toBe("med_photo0000000")
    expect((await mediaJobs(gone.id))[0].status).toBe("done")
    expect(p).toBeTruthy()
  })

  it("retries a failure, and fails the submission when it can't be done", async () => {
    const p = await submission("med_photo0000000")
    const first = (await claimMediaJob(deps))!
    await failMediaJob(deps, first.job.id, { token: first.job.token, error: "Network down" })
    expect((await h.store.points.get(p.id))!.processingStatus).toBe("processing")
    expect((await h.store.jobs.get(first.job.id))!.status).toBe("queued")

    await h.reset()
    const q = await submission("med_photo0000000")
    const c = (await claimMediaJob(deps))!
    await failMediaJob(deps, c.job.id, { token: c.job.token, error: "Not a picture", retry: false })
    expect((await h.store.points.get(q.id))!.processingStatus).toBe("failed")
  })

  it("refuses a cleaned file bigger than the upload limit", async () => {
    await submission("med_photo0000000")
    const c = (await claimMediaJob(deps))!
    await expect(mediaJobUploads(deps, c.job.id, { token: c.job.token, file: { size: 5000 } })).rejects.toBeInstanceOf(
      BadResultError,
    )
  })
})

describe("MEDIA_PROCESSING=off", () => {
  let h: StoreHarness
  beforeAll(async () => {
    h = await pgliteHarness({ mediaProcessing: false })
    mediaJobs = async (id) => (await h.store.jobs.forPoint(id)).filter((j) => j.kind === "media.process")
  })
  afterAll(async () => {
    await h.close?.()
  })

  it("lets submissions with files straight into the queue and serves their files, but still queues jobs", async () => {
    const p = await h.store.points.create(
      { title: "Sent in", location: [0, 0], media: [photo("med_photo0000000")] },
      { source: "public", termsVersion: "t" },
    )
    expect(p.processingStatus).toBe("ready")
    expect(await h.store.points.countSubmitted()).toBe(1)
    // Queued anyway, so turning processing on later handles the backlog.
    expect((await mediaJobs(p.id)).map((j) => j.status)).toEqual(["queued"])

    // The public gets unprocessed files of a published point.
    await h.addUser("usr_staff")
    await h.store.points.screen([p.id], { accept: true, by: "usr_staff" })
    const collection = await h.store.collections.create({ title: "C" })
    const story = await h.store.stories.create({ collectionId: collection.id, title: "S" })
    await h.store.stories.saveChapters(story.id, [{ id: "ch_one000000000", title: "One", points: [{ pointId: p.id }] }])
    await h.store.stories.submit(story.id, "usr_staff")
    await h.store.stories.review(story.id, { approve: true, by: "usr_staff", note: null })
    expect(await h.store.points.mediaOwner("med_photo0000000", { audience: "public" })).toBe(p.id)
  })
})
