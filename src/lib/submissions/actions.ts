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
 *
 * The guestbook (`startGuestbookEntry`, `submitGuestbookEntry`) works the same, without the rate limit:
 * visitors at the exhibition may share one Wi-Fi, and so one IP. There the captcha is the only guard.
 */
import { headers } from "next/headers"
import { z } from "zod"
import type { ActionResult } from "@/lib/actions"
import { NotFoundError, store, WorkflowError } from "@/lib/data"
import { MAX_POINT_FILES, type MediaAsset } from "@/lib/domain/schema"
import { GUESTBOOK, timeAtExhibition, UNSIGNED } from "@/lib/guestbook"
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
import { guestbookEntrySchema, publicSubmissionSchema, type GuestbookEntry, type PublicSubmission } from "./schema"
import { spotShift } from "./shift"
import { createTicket, readTicket, TICKET_MINUTES, type Ticket } from "./ticket"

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
    return start("share", input, ip, PUBLIC_MIME_TYPES)
  })
}

export async function submitPoint(ticketValue: string, input: PublicSubmission): Promise<ActionResult> {
  return guard(async () => {
    const ticket = openTicket(ticketValue, "share")
    const parsed = publicSubmissionSchema.parse(input)
    const { media } = parsed
    const fields = { ...parsed, agreedToTerms: undefined, media: undefined }
    await spendTicket(ticket, media)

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

/** What the guestbook takes: its form saves every photo as a new JPEG, which drops hidden data such as GPS. */
const GUESTBOOK_MIME_TYPES = ["image/jpeg"]

export async function startGuestbookEntry(input: {
  captchaToken: string
  /** The size of the photo, in bytes, if there is one. */
  photoSize: number | null
}): Promise<ActionResult<StartedSubmission>> {
  return guard(async () => {
    const files =
      input.photoSize === null ? [] : [{ fileName: "photo.jpg", mimeType: "image/jpeg", size: input.photoSize }]
    const ip = clientIp(await headers())
    return start("guestbook", { captchaToken: input.captchaToken, files }, ip, GUESTBOOK_MIME_TYPES)
  })
}

export async function submitGuestbookEntry(ticketValue: string, input: GuestbookEntry): Promise<ActionResult> {
  return guard(async () => {
    const ticket = openTicket(ticketValue, "guestbook")
    const { name, message, photo } = guestbookEntrySchema.parse(input)
    const assets: MediaAsset[] = photo ? [{ ...photo, kind: "image", source: "storage" }] : []
    await spendTicket(ticket, assets)
    await saveWithStoredMedia(
      getStorage(),
      mediaMaxBytes(),
      assets,
      [],
      (media) =>
        store.points.create(
          {
            title: name || UNSIGNED,
            description: message,
            textType: "testimony",
            location: GUESTBOOK.location,
            placeName: GUESTBOOK.placeName,
            capturedAt: timeAtExhibition(),
            media,
          },
          {
            source: "public",
            termsVersion: TERMS_VERSION,
            submitterHash: ticket.submitterHash,
            guestbook: GUESTBOOK.id,
          },
          { place: GUESTBOOK.place },
        ),
      GUESTBOOK_MIME_TYPES,
    )
    afterSave()
    return undefined
  })
}

/** The captcha, then the files' uploads and a ticket for `form` naming them. */
async function start(
  form: Ticket["form"],
  input: { captchaToken: string; files: MediaUploadRequest[] },
  ip: string | null,
  mimeTypes: readonly string[],
): Promise<StartedSubmission> {
  if (!(await verifyCaptcha(input.captchaToken, ip))) {
    throw new SubmissionError("The check that you're a person didn't go through. Please try it again.")
  }
  const files = z.array(mediaUploadRequestSchema).max(MAX_POINT_FILES, "You can send one file").parse(input.files)
  const storage = getStorage()
  if (files.length && !storage.canUpload) throw new MediaError("File uploads aren't available right now.")
  const uploads = await Promise.all(files.map((f) => createMediaUpload(storage, mediaMaxBytes(), f, mimeTypes)))
  const ticket = createTicket({
    id: newId("tkt"),
    form,
    files: Object.fromEntries(uploads.map((u) => [u.asset.id, u.asset.storageKey])),
    submitterHash: ip ? hashIp(ip) : null,
  })
  return { ticket, uploads }
}

function openTicket(value: string, form: Ticket["form"]): Ticket {
  const ticket = readTicket(value)
  if (ticket?.form !== form) throw new SubmissionError("This form timed out. Reload the page and send it again.")
  return ticket
}

/** Checks the files are the ticket's own, then uses it up. Call last before saving, so a typo doesn't cost it. */
async function spendTicket(ticket: Ticket, files: Pick<MediaAsset, "id" | "storageKey">[]) {
  if (files.some((f) => ticket.files[f.id] !== f.storageKey)) {
    throw new MediaError("An uploaded file isn't valid. Remove it and add it again.")
  }
  const once = await store.limits.hit(`ticket:${ticket.id}`, { max: 1, windowSeconds: TICKET_MINUTES * 60 })
  if (!once.allowed) throw new SubmissionError("This submission was already sent.")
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
