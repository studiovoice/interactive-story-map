import { describe, expect, it } from "vitest"
import { areaLabel, placeLine } from "../place-label"

const area = { neighbourhood: "Seaport", city: "New York", region: "New York", country: "United States" }

describe("place labels", () => {
  it("prefers the staff place name, else neighbourhood and city", () => {
    expect(placeLine({ placeName: "Brooklyn Bridge", ...area })).toBe("Brooklyn Bridge")
    expect(placeLine({ placeName: "", ...area })).toBe("Seaport, New York")
    expect(placeLine({ placeName: "" })).toBe("")
  })

  it("names the area without repeats, falling back to the region", () => {
    expect(areaLabel({ placeName: "", ...area })).toBe("Seaport, New York, United States")
    expect(areaLabel({ placeName: "", neighbourhood: null, city: null, region: "Nevada", country: null })).toBe(
      "Nevada",
    )
    expect(areaLabel({ placeName: "", neighbourhood: "Paris", city: "Paris", country: "France" })).toBe("Paris, France")
  })
})
