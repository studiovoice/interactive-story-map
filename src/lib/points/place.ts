import "server-only"

import { NO_PLACE, type LngLat, type LocationPrecision, type Place } from "@/lib/domain/schema"

type Located = { location: LngLat; locationPrecision: LocationPrecision }

/**
 * For a save that obscures a new spot: the true spot's area, looked up now, before the store shifts
 * the spot and forgets it (pass it to `store.points.create/update` as `place`). Undefined when
 * there's nothing to look up (not obscured, or the pin didn't move), or when the lookup failed: then
 * the store queues a lookup of the shifted center instead, which keeps only city and up.
 */
export async function lookUpTrueSpot(
  next: Located,
  previous: Located | null,
  reverse: (spot: LngLat) => Promise<Place | null>,
): Promise<Place | undefined> {
  if (next.locationPrecision !== "obscured") return undefined
  // Same rule as normalizePointLocation: an obscured point re-saved at its stored center doesn't move.
  const unchanged =
    previous?.locationPrecision === "obscured" &&
    previous.location[0] === next.location[0] &&
    previous.location[1] === next.location[1]
  if (unchanged) return undefined
  try {
    return (await reverse(next.location)) ?? NO_PLACE
  } catch (err) {
    console.warn("Couldn't look up an obscured point's area now; a job will try its shifted center:", err)
    return undefined
  }
}
