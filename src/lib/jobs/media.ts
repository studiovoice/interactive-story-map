import "server-only"

import type { DataStore } from "@/lib/data/repository"
import type { Job, MediaAsset } from "@/lib/domain/schema"
import type { StorageProvider } from "@/lib/storage"
import { parseStorageKey, thumbnailKeyFor } from "@/lib/storage/rules"
import type { CompleteRequest, FailRequest, MediaJob, UploadsRequest, UploadsResponse } from "./protocol"
import { failRequestSchema } from "./protocol"

/**
 * The app's side of file processing (`media.process` jobs), behind the /api/worker routes. See
 * `./protocol.ts` for the conversation with the worker.
 *
 * A job names a point and a media id. Everything is checked against the point again on each call:
 * a file removed from its point while the worker was busy closes the job (410) and saves nothing.
 */

/** How long a worker may hold a job. A long video is the slow case. */
export const LEASE_SECONDS = 15 * 60

export type MediaJobDeps = { store: DataStore; storage: StorageProvider; maxBytes: number }

/** The job isn't this worker's any more (lease ended and it was claimed again, or it finished). */
export class LeaseLostError extends Error {
  constructor() {
    super("This job's lease was lost")
    this.name = "LeaseLostError"
  }
}

/** The file isn't on its point any more; the job was closed. */
export class FileGoneError extends Error {
  constructor() {
    super("The file is no longer on its point")
    this.name = "FileGoneError"
  }
}

/** The worker said it uploaded something that isn't there. */
export class BadResultError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "BadResultError"
  }
}

type MediaJobRow = Extract<Job, { kind: "media.process" }>
const isMediaJob = (job: Job | null): job is MediaJobRow => job?.kind === "media.process"

type StoredFile = MediaAsset & { source: "storage"; storageKey: string }

async function findFile({ store }: MediaJobDeps, job: MediaJobRow): Promise<StoredFile | null> {
  const point = await store.points.get(job.payload.pointId)
  const file = point?.media.find((m) => m.id === job.payload.mediaId)
  return file?.source === "storage" && file.storageKey && parseStorageKey(file.storageKey)?.prefix === "points"
    ? (file as StoredFile)
    : null
}

/** A running job that `token` holds, or LeaseLostError. */
async function heldJob(deps: MediaJobDeps, jobId: string, token: string): Promise<MediaJobRow> {
  const job = await deps.store.jobs.get(jobId)
  if (!isMediaJob(job) || job.status !== "running" || job.leaseToken !== token) throw new LeaseLostError()
  return job
}

/** A held job's file, or FileGoneError after closing the job. */
async function heldFile(deps: MediaJobDeps, job: MediaJobRow): Promise<StoredFile> {
  const file = await findFile(deps, job)
  if (file) return file
  await deps.store.jobs.complete(job.id, job.leaseToken!)
  throw new FileGoneError()
}

/** The next file to process, or null. Jobs whose file is gone are closed on the way. */
export async function claimMediaJob(deps: MediaJobDeps): Promise<MediaJob | null> {
  for (;;) {
    const { job, timedOut } = await deps.store.jobs.claim(["media.process"], LEASE_SECONDS)
    for (const t of timedOut.filter(isMediaJob))
      await deps.store.points.mediaFailed(t.payload.pointId, t.payload.mediaId)
    if (!isMediaJob(job)) return null
    const file = await findFile(deps, job)
    if (!file) {
      await deps.store.jobs.complete(job.id, job.leaseToken!)
      continue
    }
    return {
      job: {
        id: job.id,
        token: job.leaseToken!,
        kind: "media.process",
        attempt: job.attempts,
        maxAttempts: job.maxAttempts,
        leaseSeconds: LEASE_SECONDS,
      },
      file: {
        mediaId: file.id,
        kind: file.kind,
        mimeType: file.mimeType ?? "application/octet-stream",
        fileName: parseStorageKey(file.storageKey)!.fileName,
        downloadUrl: await deps.storage.getReadUrl(file.storageKey),
      },
    }
  }
}

/** Presigned PUTs for what the worker made: the cleaned file over the stored one, and the thumbnail. */
export async function mediaJobUploads(
  deps: MediaJobDeps,
  jobId: string,
  req: UploadsRequest,
): Promise<UploadsResponse> {
  const job = await heldJob(deps, jobId, req.token)
  const file = await heldFile(deps, job)
  if (req.file && req.file.size > deps.maxBytes) throw new BadResultError("The cleaned file is too big")
  return {
    file: req.file
      ? await deps.storage.createUpload({
          storageKey: file.storageKey,
          mimeType: file.mimeType ?? "application/octet-stream",
          size: req.file.size,
        })
      : undefined,
    thumbnail: req.thumbnail
      ? await deps.storage.createUpload({
          storageKey: thumbnailKeyFor(file.id),
          mimeType: "image/jpeg",
          size: req.thumbnail.size,
        })
      : undefined,
  }
}

/** The worker finished: record the file as processed (and its thumbnail), then close the job. */
export async function completeMediaJob(deps: MediaJobDeps, jobId: string, req: CompleteRequest): Promise<void> {
  const job = await heldJob(deps, jobId, req.token)
  const file = await heldFile(deps, job)
  const thumbnailKey = req.thumbnail ? thumbnailKeyFor(file.id) : null
  if (thumbnailKey && !(await deps.storage.head(thumbnailKey)))
    throw new BadResultError("The thumbnail wasn't uploaded")
  if (req.cleaned && !(await deps.storage.head(file.storageKey))) throw new BadResultError("The file wasn't uploaded")
  const saved = await deps.store.points.mediaProcessed(job.payload.pointId, file.id, {
    storageKey: file.storageKey,
    thumbnailKey,
  })
  await deps.store.jobs.complete(job.id, req.token)
  if (saved === "gone") throw new FileGoneError()
}

/** The worker couldn't do it: retry later, or, out of attempts, mark the submission's files failed. */
export async function failMediaJob(deps: MediaJobDeps, jobId: string, input: FailRequest): Promise<void> {
  const req = failRequestSchema.parse(input)
  const job = await deps.store.jobs.fail(jobId, req.token, req.error, { retry: req.retry })
  if (!isMediaJob(job)) throw new LeaseLostError()
  if (job.status === "failed") await deps.store.points.mediaFailed(job.payload.pointId, job.payload.mediaId)
}
