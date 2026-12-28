import { connection, type NextRequest } from "next/server"
import { getAudience, getViewer } from "@/lib/auth/server"
import { listStaff } from "@/lib/auth/staff"
import { staffLabels } from "@/lib/auth/staff-labels"
import { store } from "@/lib/data"
import { addedByLabel, toPublicPointDetail } from "@/lib/points/public"

/**
 * GET /api/points/:id → PointDetail (the point plus the stories that use it), for the details panel.
 * Staff also get `addedBy` and see every point and story; the public gets only points in a published
 * story (404 otherwise), without their staff-only fields, and only the published stories that use them.
 */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/points/[pointId]">) {
  await connection()
  const { pointId } = await ctx.params
  const viewer = await getViewer()
  const detail = await store.points.detail(pointId, { audience: await getAudience() })
  if (!detail) return Response.json({ error: "Point not found" }, { status: 404 })
  if (!viewer) return Response.json(toPublicPointDetail(detail))
  const names = staffLabels(await listStaff())
  return Response.json({ ...detail, addedBy: addedByLabel(detail.point, (id) => names.get(id)) })
}
