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

const { placeFromGeoapify, placeResultFromGeoapify } = await import("../index")

describe("placeFromGeoapify", () => {
  it("takes the neighbourhood from suburb, the city from city else county", () => {
    expect(
      placeFromGeoapify({
        suburb: "DUMBO",
        city: "New York",
        state: "New York",
        country: "United States",
        country_code: "us",
      }),
    ).toEqual({
      neighbourhood: "DUMBO",
      city: "New York",
      region: "New York",
      country: "United States",
      countryCode: "US",
    })
    expect(placeFromGeoapify({ suburb: "Ely", county: "Ely", state: "Nevada" })).toMatchObject({
      neighbourhood: null,
      city: "Ely",
    })
    expect(placeFromGeoapify({ name: "Somewhere" })).toBeNull()
  })
})

describe("placeResultFromGeoapify", () => {
  it("normalizes a result: name, context, center, bbox and kind", () => {
    expect(
      placeResultFromGeoapify({
        place_id: "abc",
        name: "Brooklyn Bridge Park",
        street: "Furman Street",
        suburb: "Brooklyn Heights",
        city: "New York",
        state: "New York",
        country: "United States",
        lon: -73.99,
        lat: 40.7,
        result_type: "amenity",
        category: "leisure.park",
        bbox: { lon1: -73.98, lat1: 40.71, lon2: -74.0, lat2: 40.69 },
      }),
    ).toEqual({
      id: "gaabc",
      name: "Brooklyn Bridge Park",
      context: "Furman Street, Brooklyn Heights, New York, United States",
      center: [-73.99, 40.7],
      bbox: [-74.0, 40.69, -73.98, 40.71],
      kind: "park",
    })
  })

  it("names a street address by its street, and maps result types to icon kinds", () => {
    const r = placeResultFromGeoapify({
      housenumber: "1",
      street: "Main St",
      city: "Springfield",
      lon: 1,
      lat: 2,
      result_type: "building",
    })
    expect(r).toMatchObject({ name: "1 Main St", context: "Springfield", bbox: null, kind: "address" })
    expect(placeResultFromGeoapify({ name: "Soho", lon: 0, lat: 0, result_type: "suburb" }).kind).toBe("district")
    expect(placeResultFromGeoapify({ city: "Paris", lon: 0, lat: 0, result_type: "city" })).toMatchObject({
      name: "Paris",
      kind: "city",
    })
  })
})
