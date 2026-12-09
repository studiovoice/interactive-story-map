import { connection } from "next/server"
import { claimMediaJob } from "@/lib/jobs/media"
import { workerRoute } from "@/lib/jobs/routes"

/** POST /api/worker/jobs/claim: the next file to process (200), or 204. See lib/jobs/protocol.ts. */
export async function POST(request: Request) {
  await connection()
  return workerRoute(request, async (deps) => {
    const job = await claimMediaJob(deps)
    return job ? Response.json(job) : new Response(null, { status: 204 })
  })
}
