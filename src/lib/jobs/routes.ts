import "server-only"

import { z } from "zod"
import { store } from "@/lib/data"
import { getStorage, mediaMaxBytes } from "@/lib/storage"
import { isWorkerRequest } from "./auth"
import { BadResultError, FileGoneError, LeaseLostError, type MediaJobDeps } from "./media"

/** What the worker routes share: the secret check, and errors as status codes (see ./protocol.ts). */
export async function workerRoute(request: Request, handle: (deps: MediaJobDeps) => Promise<Response>) {
  // 404 rather than 401: the routes don't say they exist to anyone without the secret.
  if (!isWorkerRequest(request)) return Response.json({ error: "Not found" }, { status: 404 })
  try {
    return await handle({ store, storage: getStorage(), maxBytes: mediaMaxBytes() })
  } catch (err) {
    if (err instanceof LeaseLostError) return Response.json({ error: err.message }, { status: 409 })
    if (err instanceof FileGoneError) return Response.json({ error: err.message }, { status: 410 })
    if (err instanceof BadResultError) return Response.json({ error: err.message }, { status: 422 })
    if (err instanceof z.ZodError || err instanceof SyntaxError)
      return Response.json({ error: "Invalid request" }, { status: 400 })
    console.error(err)
    return Response.json({ error: "Something went wrong" }, { status: 500 })
  }
}
