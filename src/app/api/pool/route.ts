import { connection, type NextRequest } from "next/server"
import { getViewer } from "@/lib/auth/server"
import { store } from "@/lib/data"
import { parsePoolParams, poolPageOptions } from "@/lib/points/pool-filters"

/** Rows per request: the story editor's picker loads more as you scroll. */
const PAGE_SIZE = 20

/**
 * GET /api/pool?q=…&use=unused&issue=…&page=2 → PointPage: one page of the pool (accepted points),
 * with the same filters as /points. Staff only, for the story editor's point picker.
 */
export async function GET(req: NextRequest) {
  await connection()
  if (!(await getViewer())) return Response.json({ error: "Sign in to see the pool" }, { status: 401 })
  const { filters, page } = parsePoolParams(Object.fromEntries(req.nextUrl.searchParams))
  const result = await store.points.page({
    ...poolPageOptions(filters, page),
    audience: "staff",
    pageSize: PAGE_SIZE,
  })
  return Response.json(result)
}
