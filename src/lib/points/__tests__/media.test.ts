import { describe, expect, it } from "vitest"
import { hasVideo, mediaSummary, pointFile } from "../media"

describe("point media helpers", () => {
  it("names what the point holds", () => {
    expect(mediaSummary([])).toBe("Note")
    expect(mediaSummary(["image"])).toBe("Photo")
    expect(mediaSummary([{ kind: "audio" }])).toBe("Audio clip")
    expect(mediaSummary([{ kind: "document" }])).toBe("Document")
  })

  it("finds the point's file", () => {
    expect(pointFile([{ kind: "video" }])).toEqual({ kind: "video" })
    expect(pointFile([])).toBeUndefined()
  })

  it("knows when a point has a video", () => {
    expect(hasVideo([{ kind: "video" }])).toBe(true)
    expect(hasVideo([{ kind: "image" }])).toBe(false)
  })
})
