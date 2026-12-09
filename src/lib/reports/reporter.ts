/**
 * Who sent a report, without knowing who they are: a random id in a long-lived cookie, stored only
 * as a keyed hash (`reporterKey`). It needs no signature: a made-up or cleared cookie just makes a
 * new reporter, which the IP hash and rate limits back up. Staff are `staff:<user id>`.
 */
import { createHmac, randomBytes } from "node:crypto"
import { submissionKey } from "@/lib/submissions/secret"

export const REPORTER_COOKIE = "voice_reporter"
export const REPORTER_COOKIE_MAX_AGE = 365 * 24 * 60 * 60

const COOKIE_ID = /^[A-Za-z0-9_-]{24}$/

/** The cookie's id if it's one of ours, else null (then make a new one). */
export const readReporterId = (value: string | undefined) => (value && COOKIE_ID.test(value) ? value : null)

export const newReporterId = () => randomBytes(18).toString("base64url")

export const reporterKey = (id: string) =>
  `anon:${createHmac("sha256", submissionKey("reporter")).update(id).digest("hex").slice(0, 32)}`

export const staffReporterKey = (userId: string) => `staff:${userId}`
