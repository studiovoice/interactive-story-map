import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { StoreHarness } from "@/lib/data/__tests__/contract"
import { pgliteHarness } from "@/lib/data/__tests__/pg-harness"
import { NO_PLACE, type LngLat, type Place } from "@/lib/domain/schema"
import { lookUpTrueSpot } from "@/lib/points/place"
import { runAppJobs } from "../app-jobs"

vi.mock("next/server", () => ({ after: () => {} }))

const seaport: Place = {
  neighbourhood: "Seaport",
  city: "New York",
  region: "New York",
  country: "United States",
  countryCode: "US",
}

describe("point.geocode jobs", () => {
  let h: StoreHarness
  beforeAll(async () => {
    h = await pgliteHarness()
  })
  beforeEach(async () => {
    await h.reset()
  })
  afterAll(async () => {
    await h.close?.()
  })

  const at = (location: LngLat, extra = {}) => h.store.points.create({ title: "Here", location, ...extra })

  it("names the area of each new point, one lookup at a time", async () => {
    const a = await at([-74, 40.7])
    const b = await at([-73.9, 40.6])
    const reverse = vi.fn<(spot: LngLat) => Promise<Place | null>>(async () => seaport)
    expect(await runAppJobs({ store: h.store, reverse })).toBe(2)
    expect(reverse.mock.calls.map(([spot]) => spot).sort()).toEqual([a.location, b.location].sort())
    expect(await h.store.points.get(a.id)).toMatchObject(seaport)
    // Nothing left.
    expect(await runAppJobs({ store: h.store, reverse })).toBe(0)
  })

  it("keeps only city and up for an obscured point looked up from its shifted center", async () => {
    const p = await at([-74, 40.7], { locationPrecision: "obscured", locationRadiusM: 500 })
    const reverse = vi.fn<(spot: LngLat) => Promise<Place | null>>(async () => seaport)
    await runAppJobs({ store: h.store, reverse })
    // The stored, shifted center: the true spot isn't stored anywhere.
    expect(reverse).toHaveBeenCalledWith(p.location)
    expect(await h.store.points.get(p.id)).toMatchObject({ ...seaport, neighbourhood: null })
  })

  it("records nothing found as looked up, and retries a lookup that failed", async () => {
    const sea = await at([-40, 30])
    await runAppJobs({ store: h.store, reverse: async () => null })
    expect(await h.store.points.get(sea.id)).toMatchObject({ ...NO_PLACE })
    expect((await h.store.points.get(sea.id))!.placeGeocodedAt).toBeTruthy()

    const p = await at([-74, 40.7])
    await runAppJobs({
      store: h.store,
      reverse: async () => {
        throw new Error("Photon responded 503")
      },
    })
    const [job] = (await h.store.jobs.forPoint(p.id)).filter((j) => j.kind === "point.geocode")
    expect(job).toMatchObject({ status: "queued", lastError: "Photon responded 503" })
  })

  it("stops after `max` jobs", async () => {
    for (let i = 0; i < 3; i++) await at([-74 + i / 100, 40.7])
    expect(await runAppJobs({ store: h.store, reverse: async () => seaport }, { max: 2 })).toBe(2)
  })

  it("starts no new job once its time is up", async () => {
    for (let i = 0; i < 3; i++) await at([-74 + i / 100, 40.7])
    let clock = 0
    // Each lookup takes 20s: the second starts at 20s (inside 30s), the third would start at 40s.
    const reverse = async () => ((clock += 20_000), seaport)
    expect(await runAppJobs({ store: h.store, reverse }, { budgetMs: 30_000, now: () => clock })).toBe(2)
  })
})

describe("lookUpTrueSpot", () => {
  const reverse = vi.fn<(spot: LngLat) => Promise<Place | null>>(async () => seaport)
  const obscured = { location: [-74, 40.7] as LngLat, locationPrecision: "obscured" as const }

  it("looks up a newly obscured spot", async () => {
    expect(await lookUpTrueSpot(obscured, null, reverse)).toEqual(seaport)
    expect(reverse).toHaveBeenLastCalledWith([-74, 40.7])
    // Became obscured, or moved: also new.
    expect(await lookUpTrueSpot(obscured, { ...obscured, locationPrecision: "exact" }, reverse)).toEqual(seaport)
    expect(await lookUpTrueSpot(obscured, { ...obscured, location: [-73, 40] }, reverse)).toEqual(seaport)
  })

  it("leaves everything else to the store", async () => {
    reverse.mockClear()
    expect(await lookUpTrueSpot({ ...obscured, locationPrecision: "exact" }, null, reverse)).toBeUndefined()
    // Re-saved at its stored center: not moving.
    expect(await lookUpTrueSpot(obscured, obscured, reverse)).toBeUndefined()
    expect(reverse).not.toHaveBeenCalled()
  })

  it("records nothing found, and falls back to a job when the geocoder fails", async () => {
    expect(await lookUpTrueSpot(obscured, null, async () => null)).toEqual(NO_PLACE)
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    expect(
      await lookUpTrueSpot(obscured, null, async () => {
        throw new Error("down")
      }),
    ).toBeUndefined()
    warn.mockRestore()
  })
})
