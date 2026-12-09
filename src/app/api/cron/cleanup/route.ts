import { connection } from "next/server"
import { isCronRequest } from "@/lib/cron/auth"
import { store } from "@/lib/data"
import { runAppJobsNow } from "@/lib/jobs/run"
import { getStorage } from "@/lib/storage"
import { deleteStoredMedia, removedStorageKeys } from "@/lib/storage/media"

const DAY = 24 * 60 * 60 * 1000
/** Rejected submissions are kept this long (to restore a mistake), then deleted with their files. */
const KEEP_REJECTED_DAYS = 30
/** Submitters' IP hashes are kept this long (to spot a burst of spam), then forgotten. */
const KEEP_IP_HASH_DAYS = 7
/** Finished background jobs are kept this long (to look into a failure), then deleted. */
const KEEP_JOBS_DAYS = 14
/** Reporters' IP hashes are kept this long (one report per item per IP), then forgotten. */
const KEEP_REPORTER_IP_DAYS = 3
/** Closed reports are kept this long (repeat reports, "kept" reasons), then deleted; the audit log stays. */
const KEEP_CLOSED_REPORTS_DAYS = 90

/**
 * GET /api/cron/cleanup, daily; needs `Authorization: Bearer <CRON_SECRET>`.
 * - Deletes submissions rejected more than 30 days ago, and their files (each in the audit log,
 *   with the title and the rejection reason).
 * - Forgets submitters' IP hashes after 7 days.
 * - Deletes rate-limit counters whose window has ended.
 * - Deletes background jobs that finished more than 14 days ago.
 * - Forgets reporters' IP hashes after 3 days, and deletes reports closed more than 90 days ago.
 * - Runs app jobs left waiting (place lookups that failed or were never picked up), up to 100.
 */
export async function GET(request: Request) {
  await connection()
  if (!isCronRequest(request)) return Response.json({ error: "Not found" }, { status: 404 })
  const now = Date.now()
  const purged = await store.points.purgeRejected(new Date(now - KEEP_REJECTED_DAYS * DAY))
  await deleteStoredMedia(
    getStorage(),
    purged.flatMap((p) => removedStorageKeys(p.media, [])),
  )
  const ipHashesCleared = await store.points.clearSubmitterHashes(new Date(now - KEEP_IP_HASH_DAYS * DAY))
  const limitsDeleted = await store.limits.purgeExpired(new Date(now))
  const jobsDeleted = await store.jobs.purgeFinished(new Date(now - KEEP_JOBS_DAYS * DAY))
  const reporterIpsCleared = await store.moderation.clearIpHashes(new Date(now - KEEP_REPORTER_IP_DAYS * DAY))
  const reportsDeleted = await store.moderation.purgeClosed(new Date(now - KEEP_CLOSED_REPORTS_DAYS * DAY))
  const appJobsRun = await runAppJobsNow(100)
  return Response.json({
    purged: purged.length,
    ipHashesCleared,
    limitsDeleted,
    jobsDeleted,
    reporterIpsCleared,
    reportsDeleted,
    appJobsRun,
  })
}
