import { describe, expect, it } from "vitest"
import { timeAtExhibition } from "@/lib/guestbook"

describe("timeAtExhibition", () => {
  it("is Seattle's wall-clock time, in winter and summer", () => {
    expect(timeAtExhibition(new Date("2027-01-05T02:07:30Z"))).toBe("2027-01-04T18:07")
    expect(timeAtExhibition(new Date("2027-07-05T07:00:00Z"))).toBe("2027-07-05T00:00")
  })
})
