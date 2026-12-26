import { describe, expect, it } from "vitest"
import type { LngLat } from "@/lib/domain/schema"
import { distance } from "@/lib/geo"
import { normalizePointLocation } from "@/lib/location"
import { spotShift } from "../shift"

const pin: LngLat = [-73.99, 40.7]
const hide = (visitor: string | null, at = pin) =>
  normalizePointLocation(
    { location: at, locationPrecision: "obscured", locationRadiusM: 500 },
    undefined,
    spotShift(visitor, at, 500),
  ).location

describe("spotShift", () => {
  it("shifts a visitor's submissions from one pin to the same place", () => {
    expect(hide("visitor-a")).toEqual(hide("visitor-a"))
    expect(hide("visitor-a")).not.toEqual(pin)
  })

  it("differs per visitor and per pin", () => {
    expect(hide("visitor-b")).not.toEqual(hide("visitor-a"))
    const next: LngLat = [-73.98, 40.7]
    expect(spotShift("visitor-a", next, 500)).not.toEqual(spotShift("visitor-a", pin, 500))
  })

  it("keeps the real spot inside the circle, spread over it", () => {
    const moved = Array.from({ length: 200 }, (_, i) => distance(pin, hide(`visitor-${i}`)))
    expect(Math.max(...moved)).toBeLessThanOrEqual(500 * 0.7 + 1)
    expect(moved.filter((m) => m > 175).length).toBeGreaterThan(100)
  })

  it("stays random when the visitor isn't known", () => {
    expect(spotShift(null, pin, 500)).toBeUndefined()
  })
})
