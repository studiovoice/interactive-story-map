/**
 * What the app and the processing worker (`worker/`) send each other. Pure (only zod), so the worker
 * can use it without any of the app. The worker never touches the database or the bucket's
 * credentials: it asks the app for a job, downloads the file from a presigned URL, uploads results
 * to presigned PUTs, then reports back.
 *
 *   POST /api/worker/jobs/claim            → 200 MediaJob, or 204 when there's nothing to do
 *   POST /api/worker/jobs/<id>/uploads     UploadsRequest → UploadsResponse
 *   POST /api/worker/jobs/<id>/complete    CompleteRequest → 204
 *   POST /api/worker/jobs/<id>/fail        FailRequest → 204
 *
 * Every call sends `Authorization: Bearer <WORKER_SECRET>`. After a claim, 409 means the lease was
 * lost (the job took too long and may be someone else's now) and 410 means the file is gone (removed
 * from its point meanwhile; the job is closed). Either way the worker drops the job.
 */
import { z } from "zod"

export const workerPaths = {
  claim: "/api/worker/jobs/claim",
  uploads: (jobId: string) => `/api/worker/jobs/${encodeURIComponent(jobId)}/uploads`,
  complete: (jobId: string) => `/api/worker/jobs/${encodeURIComponent(jobId)}/complete`,
  fail: (jobId: string) => `/api/worker/jobs/${encodeURIComponent(jobId)}/fail`,
}

/** Thumbnails: JPEG, at most this many pixels on the long side. */
export const THUMBNAIL_MAX_SIDE = 640
export const THUMBNAIL_MAX_BYTES = 5 * 1024 * 1024

const token = z.string().min(1).max(100)

export const presignedPutSchema = z.object({
  url: z.string(),
  method: z.literal("PUT"),
  headers: z.record(z.string(), z.string()),
  expiresIn: z.number(),
})

export const mediaJobSchema = z.object({
  job: z.object({
    id: z.string(),
    /** Sent back with every call: proves the worker still holds this job. */
    token,
    kind: z.literal("media.process"),
    attempt: z.number().int(),
    maxAttempts: z.number().int(),
    /** Seconds the worker has before the job may be handed to another worker. */
    leaseSeconds: z.number().int(),
  }),
  file: z.object({
    mediaId: z.string(),
    kind: z.enum(["image", "video", "audio", "document"]),
    mimeType: z.string(),
    /** The stored name, `<kind>.<ext>`: the extension tells tools the format. */
    fileName: z.string(),
    /** Short-lived GET for the file. */
    downloadUrl: z.string(),
  }),
})
export type MediaJob = z.infer<typeof mediaJobSchema>

/** Sizes of the files the worker made; it gets a presigned PUT for each. */
export const uploadsRequestSchema = z.object({
  token,
  /** The file without its hidden data, to replace the stored one. */
  file: z.object({ size: z.number().int().positive() }).optional(),
  thumbnail: z.object({ size: z.number().int().positive().max(THUMBNAIL_MAX_BYTES) }).optional(),
})
export type UploadsRequest = z.infer<typeof uploadsRequestSchema>

export const uploadsResponseSchema = z.object({
  file: presignedPutSchema.optional(),
  thumbnail: presignedPutSchema.optional(),
})
export type UploadsResponse = z.infer<typeof uploadsResponseSchema>

export const completeRequestSchema = z.object({
  token,
  /** Whether the stored file was replaced (false when there was nothing to remove, e.g. plain text). */
  cleaned: z.boolean(),
  /** Whether a thumbnail was uploaded. */
  thumbnail: z.boolean(),
})
export type CompleteRequest = z.infer<typeof completeRequestSchema>

export const failRequestSchema = z.object({
  token,
  error: z.string().min(1).max(2000),
  /** False when trying again can't help (e.g. a file the tools can't read). */
  retry: z.boolean().default(true),
})
export type FailRequest = z.input<typeof failRequestSchema>
