import "server-only"

import { hasBearerSecret } from "@/lib/cron/auth"

/**
 * Whether a request comes from the processing worker: `Authorization: Bearer <WORKER_SECRET>`.
 * With no WORKER_SECRET set, the worker routes refuse everything.
 */
export function isWorkerRequest(request: Request): boolean {
  return hasBearerSecret(request, process.env.WORKER_SECRET)
}
