import { describe, expect, it, vi } from "vitest"
import { TEST_SECRET_KEY, verifyCaptcha } from "../captcha"

const reply = (body: unknown, ok = true) => vi.fn(async () => ({ ok, json: async () => body }) as Response)

describe("verifyCaptcha", () => {
  it("asks Turnstile with the secret, token and IP", async () => {
    const fetcher = reply({ success: true })
    expect(await verifyCaptcha("tok", "203.0.113.7", fetcher)).toBe(true)
    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    const body = init.body as URLSearchParams
    expect(Object.fromEntries(body)).toEqual({ secret: TEST_SECRET_KEY, response: "tok", remoteip: "203.0.113.7" })
  })

  it("says no to failures, errors and empty tokens", async () => {
    expect(await verifyCaptcha("tok", null, reply({ success: false }))).toBe(false)
    expect(await verifyCaptcha("tok", null, reply({}, false))).toBe(false)
    const broken = vi.fn(async () => {
      throw new Error("offline")
    })
    vi.spyOn(console, "error").mockImplementation(() => {})
    expect(await verifyCaptcha("tok", null, broken)).toBe(false)
    const unused = reply({ success: true })
    expect(await verifyCaptcha("", null, unused)).toBe(false)
    expect(unused).not.toHaveBeenCalled()
  })
})
