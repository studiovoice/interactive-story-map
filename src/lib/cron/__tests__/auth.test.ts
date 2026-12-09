import { afterEach, describe, expect, it, vi } from "vitest"
import { isCronRequest } from "@/lib/cron/auth"

const request = (authorization?: string) =>
  new Request("http://x/api/cron/purge-rejected", authorization ? { headers: { authorization } } : undefined)

describe("isCronRequest", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("accepts only the bearer secret", () => {
    vi.stubEnv("CRON_SECRET", "s3cret")
    expect(isCronRequest(request("Bearer s3cret"))).toBe(true)
    expect(isCronRequest(request("Bearer wrong!"))).toBe(false)
    expect(isCronRequest(request("s3cret"))).toBe(false)
    expect(isCronRequest(request())).toBe(false)
  })

  it("refuses everything when no secret is set", () => {
    vi.stubEnv("CRON_SECRET", "")
    expect(isCronRequest(request("Bearer "))).toBe(false)
    expect(isCronRequest(request())).toBe(false)
  })
})
