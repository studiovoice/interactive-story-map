import "server-only"

import { timingSafeEqual } from "node:crypto"

/**
 * Whether a request comes from our scheduler: `Authorization: Bearer <CRON_SECRET>` (what Vercel
 * Cron sends; any scheduler can send the same). With no CRON_SECRET set, scheduled routes refuse
 * everything, so a missing setting never leaves them open.
 */
export function isCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const given = Buffer.from(request.headers.get("authorization") ?? "")
  const expected = Buffer.from(`Bearer ${secret}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
