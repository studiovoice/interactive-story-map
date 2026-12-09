import { describe, expect, it } from "vitest"
import { isFiltered, labelGaps, parsePoolParams, poolHref, poolPageOptions } from "../pool-filters"

describe("pool filters", () => {
  it("round-trips through the URL", () => {
    const href =
      "/points?q=bridge&from=staff&by=usr_ada&issue=racism&space=bridges&use=unused&missing=any&type=image&page=3"
    const { filters, page } = parsePoolParams(Object.fromEntries(new URL(href, "http://x").searchParams))
    expect(page).toBe(3)
    expect(poolHref(filters, page)).toBe(href)
    expect(isFiltered(filters)).toBe(true)
  })

  it("drops malformed values instead of failing", () => {
    const { filters, page } = parsePoolParams({
      use: "sometimes",
      missing: "everything",
      type: "hologram",
      from: "aliens",
      issue: "racism; drop table",
      page: "-4",
    })
    expect(filters).toEqual({ q: "" })
    expect(page).toBe(1)
    expect(poolHref(filters)).toBe("/points")
    expect(isFiltered({ q: " " })).toBe(false)
  })

  it("asks the store for accepted points only", () => {
    expect(poolPageOptions({ q: "x", issue: "racism", use: "in-draft" }, 2)).toMatchObject({
      status: "accepted",
      q: "x",
      issueId: "racism",
      usage: "in-draft",
      page: 2,
    })
  })
})

describe("labelGaps", () => {
  const file = (spaceTypeId?: string) => ({
    id: "med_1",
    kind: "image" as const,
    source: "external" as const,
    spaceTypeId,
  })
  it("lists what a point still needs, like the store's missing filter", () => {
    expect(labelGaps({ issueIds: [], capturedAt: null, media: [file("streets"), file()] })).toEqual([
      "issues",
      "time",
      "space-type",
    ])
    expect(labelGaps({ issueIds: ["racism"], capturedAt: "2026-03-14T10:00", media: [file("streets")] })).toEqual([])
    expect(labelGaps({ issueIds: ["racism"], capturedAt: "2026-03-14T10:00", media: [] })).toEqual([])
  })
})
