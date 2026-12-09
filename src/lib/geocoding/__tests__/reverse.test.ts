import { describe, expect, it, vi } from "vitest"

vi.mock("next/cache", () => ({ cacheLife: () => {} }))
const { placeFromPhoton } = await import("../index")

describe("placeFromPhoton", () => {
  it("takes the neighbourhood from locality, else district", () => {
    expect(
      placeFromPhoton({
        name: "Brooklyn Bridge",
        locality: "Seaport",
        district: "Manhattan",
        city: "New York",
        state: "New York",
        country: "United States",
        countrycode: "us",
      }),
    ).toEqual({
      neighbourhood: "Seaport",
      city: "New York",
      region: "New York",
      country: "United States",
      countryCode: "US",
    })
    expect(placeFromPhoton({ district: "Brooklyn", city: "New York", country: "United States" })).toMatchObject({
      neighbourhood: "Brooklyn",
    })
  })

  it("falls back to the county for the city, and never repeats the city as the neighbourhood", () => {
    expect(placeFromPhoton({ district: "Ely", county: "Ely", state: "Nevada" })).toMatchObject({
      neighbourhood: null,
      city: "Ely",
      region: "Nevada",
    })
  })

  it("is null when nothing is known", () => {
    expect(placeFromPhoton({ name: "Somewhere" })).toBeNull()
  })
})
