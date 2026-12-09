/**
 * Visitors' IP addresses, for rate limits and spotting several submissions from one place, never
 * stored as they are: only as a keyed hash (HMAC-SHA256) whose key includes the day, so
 *
 * - a hash can't be turned back into an IP without the secret (IPv4 is small enough to try every
 *   address against a plain hash),
 * - hashes from different days can't be linked, and
 * - the stored hashes are cleared after a few days anyway (the cleanup route).
 *
 * Not `server-only` so tests can import it, but never import it from the browser.
 */
import { createHmac } from "node:crypto"

const DEV_SECRET = "dev-only-ip-hash-secret"

/** IP_HASH_SECRET; required in production. Changing it only breaks today's links between hashes. */
function secret(): string {
  const value = process.env.IP_HASH_SECRET
  if (value) return value
  if (process.env.NODE_ENV === "production") throw new Error("IP_HASH_SECRET is not set (see .env.example).")
  return DEV_SECRET
}

/**
 * The client's IP from the request headers: the first `x-forwarded-for` entry (set by the hosting
 * platform's proxy, e.g. Vercel, which overwrites what the client sent), else `x-real-ip`. Null if
 * neither is there (e.g. local requests without a proxy). Behind your own proxy, make sure it
 * overwrites these headers, or anyone can pick their own IP.
 */
export function clientIp(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim()
  return forwarded || headers.get("x-real-ip")?.trim() || null
}

/** The day's hash of `ip`: 32 hex characters. `at` picks the day (UTC); tests pass it. */
export function hashIp(ip: string, at = new Date()): string {
  const day = at.toISOString().slice(0, 10)
  return createHmac("sha256", secret()).update(`${day}|${ip.trim().toLowerCase()}`).digest("hex").slice(0, 32)
}
