/**
 * An upload ticket: what `startSubmission` hands the browser after the captcha and rate limit
 * pass, and `submitPoint` requires. Signed (HMAC), so it can't be forged or changed, and it names
 * the only files the submission may use, so a submission can't claim someone else's upload. It
 * expires after an hour, and `submitPoint` uses it once.
 */
import { createHmac, timingSafeEqual } from "node:crypto"
import { z } from "zod"
import { submissionKey } from "./secret"

export const TICKET_MINUTES = 60

const ticketSchema = z.object({
  /** Unique, to use the ticket only once. */
  id: z.string(),
  /** The form it's for: only the Share form is rate limited, so the guestbook's can't be used there. */
  form: z.enum(["share", "guestbook"]),
  /** The uploads this submission may include: media id → its `tmp/` storage key. */
  files: z.record(z.string(), z.string()),
  /** The submitter's IP hash when the ticket was issued (saved on the point). */
  submitterHash: z.string().nullable(),
  /** Expiry, in ms since the epoch. */
  exp: z.number(),
})
export type Ticket = z.infer<typeof ticketSchema>

const sign = (payload: string) => createHmac("sha256", submissionKey("ticket")).update(payload).digest("base64url")

export function createTicket(ticket: Omit<Ticket, "exp">, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ ...ticket, exp: now + TICKET_MINUTES * 60_000 })).toString("base64url")
  return `${payload}.${sign(payload)}`
}

/** The ticket if it's genuine and not expired; otherwise null. */
export function readTicket(value: string, now = Date.now()): Ticket | null {
  const [payload, signature, ...rest] = value.split(".")
  if (!payload || !signature || rest.length) return null
  const expected = Buffer.from(sign(payload))
  const given = Buffer.from(signature)
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try {
    const ticket = ticketSchema.parse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")))
    return ticket.exp > now ? ticket : null
  } catch {
    return null
  }
}
