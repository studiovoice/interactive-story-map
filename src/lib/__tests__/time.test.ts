import { describe, expect, it } from "vitest"
import { formatCaptured, formatRange } from "../time"

describe("formatCaptured", () => {
  it("includes the year", () => {
    expect(formatCaptured("1913-06-04T15:05")).toBe("Jun 4, 1913 · 3:05 PM")
    expect(formatCaptured("2026-03-14T10:05", false, { weekday: true })).toBe("Sat, Mar 14, 2026 · 10:05 AM")
  })

  it("gives only the part of the day when the time is approximate", () => {
    expect(formatCaptured("2026-03-14T10:05", true)).toBe("Mar 14, 2026 · Morning (approximate)")
  })

  it("says the date is unknown without one", () => {
    expect(formatCaptured(null)).toBe("Date unknown")
  })
})

describe("formatRange", () => {
  it("repeats the year only when it changes", () => {
    expect(formatRange("2026-03-14T10:00", "2026-03-14T18:00")).toBe("Mar 14, 2026")
    expect(formatRange("2026-03-14T10:00", "2026-03-16T18:00")).toBe("Mar 14 – Mar 16, 2026")
    expect(formatRange("2025-12-30T10:00", "2026-01-02T18:00")).toBe("Dec 30, 2025 – Jan 2, 2026")
  })

  it("handles a missing start or end", () => {
    expect(formatRange(null, null)).toBeNull()
    expect(formatRange("2026-03-14T10:00", null)).toBe("Mar 14, 2026")
  })
})
