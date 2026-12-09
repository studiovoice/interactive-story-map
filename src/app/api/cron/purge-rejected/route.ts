import { connection } from "next/server"
import { isCronRequest } from "@/lib/cron/auth"
import { store } from "@/lib/data"
import { getStorage } from "@/lib/storage"
import { deleteStoredMedia, removedStorageKeys } from "@/lib/storage/media"

/** Rejected submissions are kept this long (to restore a mistake), then deleted with their files. */
const KEEP_REJECTED_DAYS = 30

/**
 * GET /api/cron/purge-rejected: deletes submissions rejected more than 30 days ago, and their
 * files. Scheduled daily; needs `Authorization: Bearer <CRON_SECRET>`. Each deletion is in the
 * audit log, with the title and the rejection reason.
 */
export async function GET(request: Request) {
  await connection()
  if (!isCronRequest(request)) return Response.json({ error: "Not found" }, { status: 404 })
  const before = new Date(Date.now() - KEEP_REJECTED_DAYS * 24 * 60 * 60 * 1000)
  const purged = await store.points.purgeRejected(before)
  await deleteStoredMedia(
    getStorage(),
    purged.flatMap((p) => removedStorageKeys(p.media, [])),
  )
  return Response.json({ purged: purged.length })
}
