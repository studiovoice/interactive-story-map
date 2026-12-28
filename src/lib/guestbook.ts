/**
 * The exhibition guestbook (/guestbook): people who visited leave a photo, a message or both. An entry is a
 * public submission with `guestbook` set to this id, so it's screened and used in stories like any other. It
 * stays off the map, its search and Browse. For another exhibition, change this (with a new id).
 * Pure: browser and server.
 */
import type { LngLat, Place } from "@/lib/domain/schema"

export const GUESTBOOK = {
  id: "gould-gallery",
  placeName: "Gould Gallery",
  /** Gould Hall, University of Washington. */
  location: [-122.31274, 47.65491] satisfies LngLat as LngLat,
  place: {
    neighbourhood: "University District",
    city: "Seattle",
    region: "Washington",
    country: "United States",
    countryCode: "US",
  } satisfies Place,
  timeZone: "America/Los_Angeles",
}

/** An entry's title is the name it's signed with, or this. */
export const UNSIGNED = "A visitor"

/** The wall-clock time at the exhibition ("YYYY-MM-DDTHH:mm"), as `capturedAt` stores it. */
export function timeAtExhibition(at = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: GUESTBOOK.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at)
  const get = (type: string) => parts.find((p) => p.type === type)!.value
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`
}
