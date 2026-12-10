import "server-only"

import { cacheLife } from "next/cache"
import type { LngLat, Place } from "@/lib/domain/schema"
import type { PlaceResult } from "./types"

/**
 * Place search ("geocoding"), picked with GEOCODER:
 * - `photon` (default): a free OpenStreetMap-based geocoder built for search-as-you-type
 *   (https://photon.komoot.io, fair use, no key; the public server can be very slow).
 * - `geoapify`: OpenStreetMap-based, with an API key (GEOAPIFY_API_KEY; free plan 3,000 requests a
 *   day, attribution required). https://www.geoapify.com
 * Add others (a self-hosted Photon, Pelias, MapTiler…) as another case below.
 * The public Nominatim server is deliberately not used: its policy forbids autocomplete.
 */
export type GeocodeQuery = {
  q: string
  /** Bias results toward this spot (usually the map center). */
  near?: { lng: number; lat: number }
  limit?: number
}

export async function searchPlaces(query: GeocodeQuery): Promise<PlaceResult[]> {
  const q = query.q.trim().slice(0, 200)
  if (q.length < 2) return []
  // Round the bias so nearby map positions share cache entries.
  const near = query.near ? { lng: +query.near.lng.toFixed(1), lat: +query.near.lat.toFixed(1) } : undefined
  const limit = Math.min(Math.max(query.limit ?? 6, 1), 10)
  const provider = geocoder()
  switch (provider) {
    case "photon":
      return photon(q.toLowerCase(), near?.lng, near?.lat, limit)
    case "geoapify":
      return geoapify(q.toLowerCase(), near?.lng, near?.lat, limit)
    default:
      throw new Error(`Unknown GEOCODER "${provider}"`)
  }
}

/**
 * The area a spot is in ("reverse geocoding"): neighbourhood, city, region, country. Null when the
 * geocoder knows nothing there (open sea). Throws when it can't be reached, so a job can retry.
 * Not cached: each point is looked up once per move. The public Photon often takes ~5s, so the
 * default wait is generous; a save that waits on it can pass a shorter one.
 */
export async function reversePlace(
  [lng, lat]: LngLat,
  { timeoutMs = 20_000 }: { timeoutMs?: number } = {},
): Promise<Place | null> {
  const provider = geocoder()
  switch (provider) {
    case "photon":
      return photonReverse(lng, lat, timeoutMs)
    case "geoapify":
      return geoapifyReverse(lng, lat, timeoutMs)
    default:
      throw new Error(`Unknown GEOCODER "${provider}"`)
  }
}

function geocoder(): string {
  return process.env.GEOCODER?.trim() || "photon"
}

/** The credit the current geocoder requires, shown under place search results. */
export function geocoderCredit(): string {
  return geocoder() === "geoapify"
    ? "Powered by Geoapify · © OpenStreetMap contributors"
    : "Place search by Photon · © OpenStreetMap contributors"
}

const PHOTON_URL = process.env.PHOTON_URL ?? "https://photon.komoot.io"

export type PhotonFeature = {
  geometry: { coordinates: [number, number] }
  properties: {
    osm_type?: string
    osm_id?: number
    osm_key?: string
    osm_value?: string
    type?: string
    name?: string
    housenumber?: string
    street?: string
    locality?: string
    district?: string
    city?: string
    county?: string
    state?: string
    country?: string
    countrycode?: string
    extent?: [number, number, number, number] // [minLon, maxLat, maxLon, minLat]
  }
}

const USER_AGENT = "VOICE-Story-Map/0.1 (+https://github.com/studiovoice/web)"

async function photonReverse(lng: number, lat: number, timeoutMs: number): Promise<Place | null> {
  const url = new URL("/reverse", PHOTON_URL)
  url.searchParams.set("lon", String(lng))
  url.searchParams.set("lat", String(lat))
  url.searchParams.set("lang", "en")
  url.searchParams.set("limit", "1")
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(timeoutMs) })
  if (!res.ok) throw new Error(`Photon responded ${res.status}`)
  const data = (await res.json()) as { features: PhotonFeature[] }
  const p = data.features[0]?.properties
  return p ? placeFromPhoton(p) : null
}

/**
 * Photon's address parts, from fine to coarse: `locality` (a neighbourhood such as "Seaport"),
 * `district` (a borough or larger quarter, "Manhattan"), `city`, `county`, `state`, `country`.
 */
export function placeFromPhoton(p: PhotonFeature["properties"]): Place | null {
  const clean = (v: string | undefined) => v?.trim() || null
  const place: Place = {
    neighbourhood: clean(p.locality) ?? clean(p.district),
    city: clean(p.city) ?? clean(p.county),
    region: clean(p.state),
    country: clean(p.country),
    countryCode: clean(p.countrycode)?.toUpperCase() ?? null,
  }
  // The neighbourhood never repeats the city (a small town is often its own district).
  if (place.neighbourhood && place.neighbourhood === place.city) place.neighbourhood = null
  return Object.values(place).some(Boolean) ? place : null
}

async function photon(q: string, lng: number | undefined, lat: number | undefined, limit: number) {
  "use cache"
  cacheLife("days")
  const url = new URL("/api/", PHOTON_URL)
  url.searchParams.set("q", q)
  url.searchParams.set("limit", String(limit))
  url.searchParams.set("lang", "en")
  if (lng !== undefined && lat !== undefined) {
    url.searchParams.set("lon", String(lng))
    url.searchParams.set("lat", String(lat))
  }
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) throw new Error(`Photon responded ${res.status}`)
  const data = (await res.json()) as { features: PhotonFeature[] }
  const seen = new Set<string>()
  return (
    data.features
      // The same OSM object can come back once per role (e.g. as a square and a locality).
      .filter((f) => {
        const key = `${f.properties.osm_type}${f.properties.osm_id}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .map((f): PlaceResult => {
        const p = f.properties
        const street = [p.housenumber, p.street].filter(Boolean).join(" ")
        const name = p.name || street || p.city || p.state || "Unnamed place"
        const context = [
          p.name && street && street !== name ? street : null,
          p.locality,
          p.district,
          p.city !== name ? p.city : null,
          p.state !== name ? p.state : null,
          p.country !== name ? p.country : null,
        ]
          .filter(Boolean)
          .filter((v, i, a) => a.indexOf(v) === i)
          .join(", ")
        const e = p.extent
        return {
          id: `${p.osm_type ?? "x"}${p.osm_id ?? `${f.geometry.coordinates.join(",")}`}`,
          name,
          context,
          center: f.geometry.coordinates,
          bbox: e ? [e[0], e[3], e[2], e[1]] : null,
          kind: p.osm_value === "park" ? "park" : (p.type ?? p.osm_value ?? "place"),
        }
      })
  )
}

// ── Geoapify ────────────────────────────────────────────────────────────────

const GEOAPIFY_URL = "https://api.geoapify.com/v1/geocode/"

/** One `results` item of a Geoapify `format=json` response (the fields we use). */
export type GeoapifyResult = {
  place_id?: string
  name?: string
  housenumber?: string
  street?: string
  suburb?: string
  district?: string
  city?: string
  county?: string
  state?: string
  country?: string
  country_code?: string
  formatted?: string
  lon: number
  lat: number
  result_type?: string
  category?: string
  bbox?: { lon1: number; lat1: number; lon2: number; lat2: number }
}

async function geoapifyFetch(path: string, params: Record<string, string>, timeoutMs: number) {
  const key = process.env.GEOAPIFY_API_KEY
  if (!key) throw new Error("GEOAPIFY_API_KEY is not set (GEOCODER=geoapify).")
  const url = new URL(path, GEOAPIFY_URL)
  for (const [k, v] of Object.entries({ ...params, lang: "en", format: "json", apiKey: key }))
    url.searchParams.set(k, v)
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
  if (!res.ok) throw new Error(`Geoapify responded ${res.status}`)
  const data = (await res.json()) as { results?: GeoapifyResult[] }
  return data.results ?? []
}

async function geoapify(q: string, lng: number | undefined, lat: number | undefined, limit: number) {
  "use cache"
  cacheLife("days")
  const params: Record<string, string> = { text: q, limit: String(limit) }
  if (lng !== undefined && lat !== undefined) params.bias = `proximity:${lng},${lat}`
  const results = await geoapifyFetch("autocomplete", params, 6000)
  const seen = new Set<string>()
  return results.map(placeResultFromGeoapify).filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)))
}

export function placeResultFromGeoapify(r: GeoapifyResult): PlaceResult {
  const street = [r.housenumber, r.street].filter(Boolean).join(" ")
  const name =
    r.name || street || r.suburb || r.city || r.county || r.state || r.country || r.formatted || "Unnamed place"
  const context = [
    r.name && street && street !== name ? street : null,
    r.suburb,
    r.district,
    r.city,
    r.state,
    r.country,
  ]
    .filter((v): v is string => !!v && v !== name)
    .filter((v, i, a) => a.indexOf(v) === i)
    .join(", ")
  const b = r.bbox
  const bbox: PlaceResult["bbox"] =
    b && [b.lon1, b.lat1, b.lon2, b.lat2].every(Number.isFinite)
      ? [Math.min(b.lon1, b.lon2), Math.min(b.lat1, b.lat2), Math.max(b.lon1, b.lon2), Math.max(b.lat1, b.lat2)]
      : null
  const type = r.result_type
  const kind = r.category?.startsWith("leisure.park")
    ? "park"
    : type === "suburb"
      ? "district"
      : type === "building"
        ? "address"
        : type && type !== "unknown" && type !== "amenity"
          ? type
          : "place"
  return {
    id: r.place_id ? `ga${r.place_id}` : `ga${r.lon},${r.lat}`,
    name,
    context,
    center: [r.lon, r.lat],
    bbox,
    kind,
  }
}

async function geoapifyReverse(lng: number, lat: number, timeoutMs: number): Promise<Place | null> {
  const [r] = await geoapifyFetch("reverse", { lon: String(lng), lat: String(lat), limit: "1" }, timeoutMs)
  return r ? placeFromGeoapify(r) : null
}

/** Geoapify's address parts: `suburb` (a neighbourhood) or `district`, `city`, `county`, `state`, `country`. */
export function placeFromGeoapify(r: Partial<GeoapifyResult>): Place | null {
  const clean = (v: string | undefined) => v?.trim() || null
  const place: Place = {
    neighbourhood: clean(r.suburb) ?? clean(r.district),
    city: clean(r.city) ?? clean(r.county),
    region: clean(r.state),
    country: clean(r.country),
    countryCode: clean(r.country_code)?.toUpperCase() ?? null,
  }
  if (place.neighbourhood && place.neighbourhood === place.city) place.neighbourhood = null
  return Object.values(place).some(Boolean) ? place : null
}

export type { PlaceResult } from "./types"
