import type { Point } from "@/lib/domain/schema"

type Named = Pick<Point, "placeName"> & Partial<Pick<Point, "neighbourhood" | "city" | "region" | "country">>

/** The area a point is in, from reverse geocoding: "Seaport, New York, United States", or "". */
export function areaLabel(p: Named): string {
  const parts = [p.neighbourhood, p.city, p.country ?? p.region]
  return parts.filter((v, i): v is string => !!v && parts.indexOf(v) === i).join(", ")
}

/** A short "where": the place name staff gave it, else its neighbourhood and city, or "". */
export function placeLine(p: Named): string {
  if (p.placeName) return p.placeName
  const parts = [p.neighbourhood, p.city ?? p.region]
  return parts.filter((v, i): v is string => !!v && parts.indexOf(v) === i).join(", ")
}
