import { describe, expect, it } from "vitest"
import { placeNameForPin } from "../place-name"

// Prospect Park, roughly 1.5 km across.
const park = {
  name: "Prospect Park",
  center: [-73.969, 40.661] as [number, number],
  bbox: [-73.981, 40.651, -73.962, 40.673] as [number, number, number, number],
}
const address = { name: "123 Main St", center: [-73.99, 40.7] as [number, number], bbox: null }

describe("placeNameForPin", () => {
  it("keeps a name while the pin is inside the place's extent", () => {
    expect(placeNameForPin(park, [-73.97, 40.66])).toBe("Prospect Park")
  })

  it("drops it once the pin is moved out", () => {
    expect(placeNameForPin(park, [-73.99, 40.7])).toBe("")
  })

  it("keeps a point place's name only near it", () => {
    expect(placeNameForPin(address, [-73.991, 40.7005])).toBe("123 Main St")
    expect(placeNameForPin(address, [-73.98, 40.7])).toBe("")
  })

  it("never names an address for a hidden spot", () => {
    expect(placeNameForPin(address, address.center, 500)).toBe("")
  })

  it("names a hidden spot's area only when it's wider than the obscuring radius", () => {
    expect(placeNameForPin(park, [-73.97, 40.66], 500)).toBe("Prospect Park")
    expect(placeNameForPin(park, [-73.97, 40.66], 5000)).toBe("")
  })

  it("is empty with no place or no pin", () => {
    expect(placeNameForPin(null, [0, 0])).toBe("")
    expect(placeNameForPin(park, null)).toBe("")
  })
})
