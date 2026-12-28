import { describe, expect, it } from "vitest"
import { browseHref, hasFilters, parseBrowseParams, toPageOptions, type BrowseFilters } from "../browse-filters"

const none: BrowseFilters = { q: "", tags: [] }

describe("browse filters", () => {
  it("round-trip through the URL", () => {
    const filters: BrowseFilters = {
      q: "bridge",
      tags: ["march", "art & music"],
      from: "2026-03-01",
      to: "2026-03-31",
      type: "image",
      story: "sty_1",
      bbox: [-74.05, 40.68, -73.9, 40.8],
    }
    const href = browseHref(filters, 2)
    expect(href).toBe(
      "/browse?q=bridge&tag=march&tag=art+%26+music&from=2026-03-01&to=2026-03-31&type=image&story=sty_1&bbox=-74.05%2C40.68%2C-73.9%2C40.8&page=2",
    )
    const params = Object.fromEntries(
      [...new URL(href, "http://x").searchParams.keys()].map((k) => {
        const v = new URL(href, "http://x").searchParams.getAll(k)
        return [k, v.length > 1 ? v : v[0]]
      }),
    )
    expect(parseBrowseParams(params)).toEqual({ filters, page: 2 })
  })

  it("start with no filters on page 1", () => {
    expect(parseBrowseParams({})).toEqual({
      filters: { q: "", tags: [], from: undefined, to: undefined, type: undefined, story: undefined, bbox: undefined },
      page: 1,
    })
    expect(browseHref(none)).toBe("/browse")
    expect(hasFilters(none)).toBe(false)
    expect(hasFilters({ ...none, tags: ["march"] })).toBe(true)
  })

  it("drop malformed values instead of failing", () => {
    const { filters, page } = parseBrowseParams({
      from: "2026-02-30",
      to: "14/03/2026",
      type: "spreadsheet",
      bbox: "1,2,3",
      page: "-4",
      tag: [" march ", "", "march", "x".repeat(41)],
    })
    expect(filters).toMatchObject({ from: undefined, to: undefined, type: undefined, bbox: undefined, tags: ["march"] })
    expect(page).toBe(1)
    expect(parseBrowseParams({ bbox: "0,10,10,5" }).filters.bbox).toBeUndefined() // south above north
    expect(parseBrowseParams({ bbox: "200,0,10,5" }).filters.bbox).toBeUndefined()
    expect(parseBrowseParams({ bbox: "170,-20,-170,-10" }).filters.bbox).toEqual([170, -20, -170, -10])
  })

  it("cap the number of tags", () => {
    const tags = Array.from({ length: 15 }, (_, i) => `t${i}`)
    expect(parseBrowseParams({ tag: tags }).filters.tags).toHaveLength(10)
  })

  it("map to store options", () => {
    expect(toPageOptions({ ...none, from: "2026-03-01", type: "note", story: "sty_1" }, 3, 24)).toEqual({
      q: "",
      tags: [],
      capturedFrom: "2026-03-01",
      capturedTo: undefined,
      type: "note",
      storyId: "sty_1",
      bbox: undefined,
      guestbook: false,
      page: 3,
      pageSize: 24,
    })
  })
})
