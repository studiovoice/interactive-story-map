/**
 * Which searched place name, if any, to keep with a pin. Pure: browser and server.
 *
 * A visitor may search for a place and then move the pin elsewhere, so the name is kept only
 * while the pin is still in that place. For an obscured location the name must not give the spot
 * away, so only an area at least as wide as the obscuring radius is kept (a neighbourhood, not an
 * address).
 */
import type { LngLat } from "@/lib/domain/schema"
import { distance } from "@/lib/geo"
import type { PlaceResult } from "./types"

/** How close the pin must stay to a place with no extent (an address, a landmark). */
export const PLACE_POINT_RADIUS_M = 300

export function placeNameForPin(
  place: Pick<PlaceResult, "name" | "center" | "bbox"> | null,
  pin: LngLat | null,
  /** The obscuring radius when the spot is hidden; null otherwise. */
  obscuredRadiusM: number | null = null,
): string {
  if (!place || !pin) return ""
  const { bbox } = place
  if (obscuredRadiusM != null) {
    if (!bbox) return ""
    const [w, s, e, n] = bbox
    const width = distance([w, (s + n) / 2], [e, (s + n) / 2])
    const height = distance([w, s], [w, n])
    if (Math.min(width, height) < obscuredRadiusM) return ""
  }
  const inside = bbox
    ? pin[0] >= bbox[0] && pin[0] <= bbox[2] && pin[1] >= bbox[1] && pin[1] <= bbox[3]
    : distance(pin, place.center) <= PLACE_POINT_RADIUS_M
  return inside ? place.name.trim() : ""
}
