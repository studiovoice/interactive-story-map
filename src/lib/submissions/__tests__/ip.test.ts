import { afterEach, describe, expect, it, vi } from "vitest"
import { clientIp, hashIp } from "../ip"

describe("clientIp", () => {
  it("takes the first forwarded address, then x-real-ip", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": " 203.0.113.7 , 10.0.0.1" }))).toBe("203.0.113.7")
    expect(clientIp(new Headers({ "x-real-ip": "2001:db8::1" }))).toBe("2001:db8::1")
    expect(clientIp(new Headers())).toBeNull()
  })
})

describe("hashIp", () => {
  afterEach(() => vi.unstubAllEnvs())
  const day1 = new Date("2026-12-08T10:00:00Z")
  const day1Later = new Date("2026-12-08T23:59:00Z")
  const day2 = new Date("2026-12-09T00:01:00Z")

  it("is stable within a day and changes the next", () => {
    const h = hashIp("203.0.113.7", day1)
    expect(h).toMatch(/^[0-9a-f]{32}$/)
    expect(hashIp("203.0.113.7", day1Later)).toBe(h)
    expect(hashIp("203.0.113.7", day2)).not.toBe(h)
    expect(hashIp("203.0.113.8", day1)).not.toBe(h)
    expect(hashIp("2001:DB8::1", day1)).toBe(hashIp("2001:db8::1", day1))
  })

  it("depends on the secret, and needs one in production", () => {
    vi.stubEnv("IP_HASH_SECRET", "one")
    const one = hashIp("203.0.113.7", day1)
    vi.stubEnv("IP_HASH_SECRET", "two")
    expect(hashIp("203.0.113.7", day1)).not.toBe(one)
    vi.stubEnv("IP_HASH_SECRET", "")
    vi.stubEnv("NODE_ENV", "production")
    expect(() => hashIp("203.0.113.7", day1)).toThrow(/IP_HASH_SECRET/)
  })
})
