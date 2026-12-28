"use server"

/*
 * The public form's two actions. No session: anyone may call them, so they check other things.
 *
 * 1. `startSubmission`: rate limit per IP (hashed), then the captcha, then the files' types and
 *    sizes. Returns presigned uploads (to `tmp/`) and a signed ticket naming them.
 * 2. The browser uploads the files straight to the bucket.
 * 3. `submitPoint`: the ticket (genuine, not expired, used once), the fields, and the files (each
 *    one from the ticket, really uploaded, and of an allowed type and size, read from the bucket).
 *    Then the point is created as a `submitted` public submission with the terms version.
 *
 * Files are only accepted after the captcha, so the bucket can't be filled without solving one.
 */
import { headers } from "next/headers"
import { z } from "zod"
import type { ActionResult } from "@/lib/actions"
import { NotFoundError, store, WorkflowError } from "@/lib/data"
import { MAX_POINT_FILES } from "@/lib/domain/schema"
import { newId } from "@/lib/ids"
import { afterSave, trueSpotPlace } from "@/lib/jobs/run"
import { TERMS_VERSION } from "@/lib/legal/terms"
import { getStorage, mediaMaxBytes } from "@/lib/storage"
import { PUBLIC_MIME_TYPES } from "@/lib/storage/rules"
import {
  createMediaUpload,
  MediaError,
  mediaUploadRequestSchema,
  saveWithStoredMedia,
  type MediaUpload,
  type MediaUploadRequest,
} from "@/lib/storage/media"
import { verifyCaptcha } from "./captcha"
import { clientIp, hashIp } from "./ip"
import { publicSubmissionSchema, type PublicSubmission } from "./schema"
import { spotShift } from "./shift"
import { createTicket, readTicket, TICKET_MINUTES } from "./ticket"

/**
 * Submissions started per IP. Each carries one file, so someone sharing a set of photos sends one
 * per photo. Every one still needs a captcha.
 */
const SUBMIT_LIMIT = { max: 20, windowSeconds: 60 * 60 }

/** A refusal the submitter can act on; shown as the error message. */
class SubmissionError extends Error {}

export type StartedSubmission = { ticket: string; uploads: MediaUpload[] }

export async function startSubmission(input: {
  captchaToken: string
  files: MediaUploadRequest[]
}): Promise<ActionResult<StartedSubmission>> {
  return guard(async () => {
    const ip = clientIp(await headers())
    const submitterHash = ip ? hashIp(ip) : null
    // Checked before the captcha: cheap, and failed captchas count too.
    const limit = await store.limits.hit(`submit:${submitterHash ?? "unknown"}`, SUBMIT_LIMIT)
    if (!limit.allowed) {
      const minutes = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60))
      throw new SubmissionError(
        `You've sent several submissions in a short time. Please try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
      )
    }
    if (!(await verifyCaptcha(input.captchaToken, ip))) {
      throw new SubmissionError("The check that you're a person didn't go through. Please try it again.")
    }
    const files = z.array(mediaUploadRequestSchema).max(MAX_POINT_FILES, "You can send one file").parse(input.files)
    const storage = getStorage()
    if (files.length && !storage.canUpload) throw new MediaError("File uploads aren't available right now.")
    const uploads = await Promise.all(
      files.map((f) => createMediaUpload(storage, mediaMaxBytes(), f, PUBLIC_MIME_TYPES)),
    )
    const ticket = createTicket({
      id: newId("tkt"),
      files: Object.fromEntries(uploads.map((u) => [u.asset.id, u.asset.storageKey])),
      submitterHash,
    })
    return { ticket, uploads }
  })
}

export async function submitPoint(ticketValue: string, input: PublicSubmission): Promise<ActionResult> {
  return guard(async () => {
    const ticket = readTicket(ticketValue)
    if (!ticket) throw new SubmissionError("This form timed out. Reload the page and send it again.")
    const parsed = publicSubmissionSchema.parse(input)
    const { media } = parsed
    const fields = { ...parsed, agreedToTerms: undefined, media: undefined }
    if (media.some((m) => ticket.files[m.id] !== m.storageKey)) {
      throw new MediaError("An uploaded file isn't valid. Remove it and add it again.")
    }
    // Once per ticket, checked last before saving so a typo in the form doesn't use it up.
    const once = await store.limits.hit(`ticket:${ticket.id}`, { max: 1, windowSeconds: TICKET_MINUTES * 60 })
    if (!once.allowed) throw new SubmissionError("This submission was already sent.")

    const assets = media.map((m) => ({ ...m, source: "storage" as const }))
    const place = await trueSpotPlace(fields)
    await saveWithStoredMedia(
      getStorage(),
      mediaMaxBytes(),
      assets,
      [],
      (verified) =>
        store.points.create(
          { ...fields, media: verified },
          { source: "public", termsVersion: TERMS_VERSION, submitterHash: ticket.submitterHash },
          { place, shift: spotShift(ticket.submitterHash, fields.location, fields.locationRadiusM) },
        ),
      PUBLIC_MIME_TYPES,
    )
    afterSave()
    return undefined
  })
}

async function guard<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (err) {
    if (err instanceof z.ZodError) {
      return {
        ok: false,
        error: err.issues[0]?.message ?? "Some fields are invalid",
        fieldErrors: z.flattenError(err).fieldErrors as Record<string, string[]>,
      }
    }
    if (err instanceof SubmissionError || err instanceof MediaError || err instanceof WorkflowError) {
      return { ok: false, error: err.message }
    }
    // An issue id that doesn't exist: only a tampered request sends one.
    if (err instanceof NotFoundError)
      return { ok: false, error: "Something in the form isn't valid. Reload and try again." }
    console.error(err)
    return { ok: false, error: "Something went wrong. Please try again." }
  }
}
