import { describe, expect, it } from "vitest"
import type { LngLat } from "@/lib/domain/schema"
import { stackByLocation } from "../geo"

const at = (id: string, location: LngLat) => ({ id, location })
const ids = (stacks: { id: string }[][]) => stacks.map((s) => s.map((p) => p.id))

describe("stackByLocation", () => {
  it("stacks points on the same spot, in input order", () => {
    const stacks = stackByLocation([
      at("a", [-73.99, 40.7]),
      at("b", [-73.98, 40.7]),
      at("c", [-73.99, 40.7]),
      at("d", [-73.99, 40.7]),
    ])
    expect(ids(stacks)).toEqual([["a", "c", "d"], ["b"]])
  })

  it("stacks points a few metres apart, but not ones further away", () => {
    // 0.00005° of latitude is about 5.5 m; 0.0002° about 22 m.
    const stacks = stackByLocation([at("a", [2.35, 48.85]), at("near", [2.35, 48.85005]), at("far", [2.35, 48.8502])])
    expect(ids(stacks)).toEqual([["a", "near"], ["far"]])
  })

  it("finds a stack across a grid cell border", () => {
    // Either side of a cell edge, under a metre apart.
    const lat = 40.7
    const stacks = stackByLocation([at("a", [10, lat]), at("b", [10, lat + 0.000005]), at("c", [10, lat - 0.000005])])
    expect(ids(stacks)).toEqual([["a", "b", "c"]])
  })

  it("keeps every point in exactly one stack", () => {
    const points = Array.from({ length: 200 }, (_, i) => at(`p${i}`, [(i % 7) * 0.00003, Math.floor(i / 7) * 0.00003]))
    const stacks = stackByLocation(points)
    expect(
      stacks
        .flat()
        .map((p) => p.id)
        .sort(),
    ).toEqual(points.map((p) => p.id).sort())
  })
})
