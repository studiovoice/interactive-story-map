import "server-only"

import { store } from "@/lib/data"
import { reversePlace } from "@/lib/geocoding"
import { lookUpTrueSpot } from "@/lib/points/place"
import type { LngLat, LocationPrecision } from "@/lib/domain/schema"
import { runAppJobs, runAppJobsSoon, type AppJobDeps } from "./app-jobs"

/** The app's own jobs and place lookups, wired to the real store and geocoder. */
const deps: AppJobDeps = { store, reverse: reversePlace }

/** Call after a save that may have queued jobs: they run once the response is sent. */
export const afterSave = () => runAppJobsSoon(deps)

/** Drain up to `max` app jobs now (the cleanup route). */
export const runAppJobsNow = (max: number) => runAppJobs(deps, { max })

type Located = { location: LngLat; locationPrecision: LocationPrecision }

/**
 * See `lookUpTrueSpot`: the area of a newly obscured spot, before it's shifted. The save waits on
 * it, so it gets less time than a job; past that, a job looks up the shifted center instead.
 */
export const trueSpotPlace = (next: Located, previous: Located | null = null) =>
  lookUpTrueSpot(next, previous, (spot) => reversePlace(spot, { timeoutMs: 10_000 }))
