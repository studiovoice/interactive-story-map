import { connection, type NextRequest } from "next/server"
import { getAudience, getViewer } from "@/lib/auth/server"
import { store } from "@/lib/data"
import { getStorage } from "@/lib/storage"
import { parseStorageKey } from "@/lib/storage/rules"

/**
 * GET /api/media/{points,tmp}/<mediaId>/<file> → 302 to a short-lived presigned URL in the bucket.
 * The bucket stays private; `mediaUrl()` points stored media here.
 *
 * A file is only served to someone who may see its point (the same rule as every other read): for
 * the public, a point in a published story. `tmp/` keys (uploads not saved on a point yet, so the
 * point form can preview them) are for staff only, since only staff can upload for now. Anything
 * else is a 404, so the response doesn't say whether the file exists.
 */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/media/[...key]">) {
  await connection()
  const { key } = await ctx.params
  const storageKey = key.join("/")
  const storage = getStorage()
  const parsed = parseStorageKey(storageKey)
  if (!storage.canUpload || !parsed) return notFound()

  if (parsed.prefix === "tmp") {
    // Public submissions (docs/plans/submissions-curation-moderation.md, C4) will need their own previews.
    if (!(await getViewer())) return notFound()
  } else if (!(await store.points.mediaOwner(parsed.mediaId, { audience: await getAudience() }))) {
    return notFound()
  }

  const url = await storage.getReadUrl(storageKey)
  return new Response(null, {
    status: 302,
    // Private: never kept by a shared cache, so one viewer's access doesn't serve another. Shorter
    // than the signed URL's lifetime, so a cached redirect never points at an expired URL.
    headers: { Location: url, "Cache-Control": "private, max-age=60" },
  })
}

const notFound = () => Response.json({ error: "Not found" }, { status: 404 })
