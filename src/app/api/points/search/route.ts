import type { NextRequest } from "next/server"
import { getAudience } from "@/lib/auth/server"
import { store } from "@/lib/data"
import type { PointSearchResult } from "@/lib/domain/schema"
import { lngLatFromParams } from "@/lib/geo"
import { toPublicSearchResult } from "@/lib/points/public"

/**
 * GET /api/points/search?q=bridge&lat=40.7&lng=-74&limit=5
 * → PointSearchResult: every matching id (to filter the map) and the closest few in full, without
 * staff-only fields (the search box doesn't need them, for anyone). Only points the viewer may see:
 * for the public, points in a published story.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams
  const q = (sp.get("q") ?? "").trim().slice(0, 200)
  if (!q) return Response.json({ ids: [], total: 0, top: [] } satisfies PointSearchResult)
  const limit = Math.min(Math.max(Number(sp.get("limit")) || 5, 1), 50)
  const result = await store.points.search({ q, near: lngLatFromParams(sp), limit, audience: await getAudience() })
  return Response.json(toPublicSearchResult(result))
}
