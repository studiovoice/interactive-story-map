import { describe, expect, it } from "vitest"
import { newReporterId, readReporterId, reporterKey } from "../reporter"

describe("reporter ids", () => {
  it("makes ids it accepts back, and refuses anything else", () => {
    const id = newReporterId()
    expect(readReporterId(id)).toBe(id)
    expect(readReporterId(undefined)).toBeNull()
    expect(readReporterId("short")).toBeNull()
    expect(readReporterId(`${id.slice(0, 23)}/`)).toBeNull()
  })

  it("keys a reporter by a keyed hash of the id, the same each time", () => {
    const id = newReporterId()
    expect(reporterKey(id)).toBe(reporterKey(id))
    expect(reporterKey(id)).toMatch(/^anon:[0-9a-f]{32}$/)
    expect(reporterKey(id)).not.toBe(reporterKey(newReporterId()))
  })
})
