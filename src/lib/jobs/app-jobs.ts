import "server-only"

import { after } from "next/server"
import type { DataStore } from "@/lib/data/repository"
import { NO_PLACE, type Job, type LngLat, type Place } from "@/lib/domain/schema"

/**
 * Jobs the app runs itself (no outside worker): `point.geocode` names a point's area.
 *
 * They run right after the response that queued them (`runAppJobsSoon`, via `after()`), a few at a
 * time and one after another, so the geocoder sees a trickle of requests. The daily cleanup route
 * picks up anything left (a failed lookup's retry, a backlog after a migration).
 */

export type AppJobDeps = { store: DataStore; reverse: (spot: LngLat) => Promise<Place | null> }

type GeocodeJob = Extract<Job, { kind: "point.geocode" }>

/** A lookup takes seconds at most; a job not finished by then can be tried again. */
const LEASE_SECONDS = 60

/**
 * Look up the area of the point's stored location. For an obscured point that's the shifted center,
 * which can sit in the next neighbourhood, so only city and up are kept. (When the true spot could
 * be looked up at save time, there's no job: see `lookUpTrueSpot`.)
 */
async function geocodePoint(deps: AppJobDeps, job: GeocodeJob): Promise<void> {
  const point = await deps.store.points.get(job.payload.pointId)
  if (!point) return
  const found = await deps.reverse(point.location)
  const place = found ?? NO_PLACE
  await deps.store.points.setPlace(
    point.id,
    point.locationPrecision === "obscured" ? { ...place, neighbourhood: null } : place,
    point.location,
  )
}

/**
 * Runs up to `max` due app jobs, one at a time, starting no new one after `budgetMs` (a lookup can
 * take a few seconds, and a serverless function only gets a minute or so). Returns how many ran
 * (done or failed).
 */
export async function runAppJobs(
  deps: AppJobDeps,
  { max = 5, budgetMs = 30_000, now = Date.now }: { max?: number; budgetMs?: number; now?: () => number } = {},
): Promise<number> {
  const stopAt = now() + budgetMs
  let ran = 0
  while (ran < max && now() < stopAt) {
    const { job } = await deps.store.jobs.claim(["point.geocode"], LEASE_SECONDS)
    if (job?.kind !== "point.geocode") break
    try {
      await geocodePoint(deps, job)
      await deps.store.jobs.complete(job.id, job.leaseToken!)
    } catch (err) {
      await deps.store.jobs.fail(job.id, job.leaseToken!, (err as Error).message ?? String(err))
    }
    ran++
  }
  return ran
}

/** After the current response, run a few app jobs (e.g. the lookup a save just queued). */
export function runAppJobsSoon(deps: AppJobDeps) {
  after(async () => {
    try {
      await runAppJobs(deps)
    } catch (err) {
      console.error("App jobs failed:", err)
    }
  })
}
