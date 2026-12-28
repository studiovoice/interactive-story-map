import { describe, expect, it } from "vitest"
import { createTicket, readTicket } from "../ticket"

const data = { id: "tkt_1", form: "share" as const, files: { med_a: "tmp/med_a/image.jpg" }, submitterHash: "abc" }

describe("upload tickets", () => {
  it("round-trips until they expire", () => {
    const t = createTicket(data, 1_000)
    expect(readTicket(t, 2_000)).toMatchObject(data)
    expect(readTicket(t, 1_000 + 60 * 60_000 + 1)).toBeNull()
  })

  it("refuses anything changed or made up", () => {
    const [payload, sig] = createTicket(data).split(".")
    const forged = Buffer.from(
      JSON.stringify({ ...data, files: { med_b: "points/med_b/x.jpg" }, exp: Date.now() + 1e6 }),
    )
    for (const bad of [
      `${forged.toString("base64url")}.${sig}`,
      `${payload}.${sig.slice(0, -2)}xx`,
      payload,
      `${payload}.${sig}.extra`,
      "",
    ]) {
      expect(readTicket(bad), bad).toBeNull()
    }
  })
})
