/**
 * The key for what the public forms sign or hash: IP hashes, upload tickets, reporter
 * cookies and hidden spots' shifts.
 * IP_HASH_SECRET; required in production. Each use derives its own key from it (`purpose`), so a
 * value made for one can never pass as the other.
 */
import { createHmac } from "node:crypto"

const DEV_SECRET = "dev-only-ip-hash-secret"

export function submissionKey(purpose: "ip" | "ticket" | "reporter" | "shift"): Buffer {
  const value = process.env.IP_HASH_SECRET
  if (!value && process.env.NODE_ENV === "production") throw new Error("IP_HASH_SECRET is not set (see .env.example).")
  return createHmac("sha256", value || DEV_SECRET)
    .update(`voice:${purpose}`)
    .digest()
}
