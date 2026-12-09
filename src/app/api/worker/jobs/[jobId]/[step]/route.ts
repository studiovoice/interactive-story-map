import { connection } from "next/server"
import { completeMediaJob, failMediaJob, mediaJobUploads } from "@/lib/jobs/media"
import { completeRequestSchema, failRequestSchema, uploadsRequestSchema } from "@/lib/jobs/protocol"
import { workerRoute } from "@/lib/jobs/routes"

/**
 * POST /api/worker/jobs/<id>/uploads | complete | fail: the steps of a claimed job.
 * See lib/jobs/protocol.ts.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/worker/jobs/[jobId]/[step]">) {
  await connection()
  const { jobId, step } = await ctx.params
  return workerRoute(request, async (deps) => {
    const body: unknown = await request.json()
    switch (step) {
      case "uploads":
        return Response.json(await mediaJobUploads(deps, jobId, uploadsRequestSchema.parse(body)))
      case "complete":
        await completeMediaJob(deps, jobId, completeRequestSchema.parse(body))
        return new Response(null, { status: 204 })
      case "fail":
        await failMediaJob(deps, jobId, failRequestSchema.parse(body))
        return new Response(null, { status: 204 })
      default:
        return Response.json({ error: "Not found" }, { status: 404 })
    }
  })
}
