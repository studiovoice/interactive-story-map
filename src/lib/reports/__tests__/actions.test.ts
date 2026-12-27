/**
 * The report action: limits, captcha, visibility and the reporter's identity, with the store,
 * session and Turnstile mocked. The cookie hashing and IP hashing are the real ones.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const visiblePoint = { point: { id: "pt_1", title: "The bridge", media: [{ id: "med_a" }, { id: "med_b" }] } }
const store = vi.hoisted(() => ({
  limits: { hit: vi.fn(async () => ({ allowed: true, count: 1, retryAfterSeconds: 0 })) },
  points: { detail: vi.fn(async (): Promise<unknown> => null) },
  stories: { getDetail: vi.fn(async (): Promise<unknown> => ({ id: "sty_1" })) },
  moderation: {
    report: vi.fn(async (): Promise<unknown> => ({ status: "recorded", held: false, report: {} })),
  },
}))
const captcha = vi.hoisted(() => ({ ok: true }))
const viewer = vi.hoisted(() => ({ current: null as null | { id: string; role: string } }))
const jar = vi.hoisted(() => {
  const values = new Map<string, string>()
  return {
    values,
    get: (name: string) => (values.has(name) ? { value: values.get(name) } : undefined),
    set: vi.fn((name: string, value: string) => void values.set(name, value)),
  }
})
const revalidatePath = vi.hoisted(() => vi.fn())
const notifyTakenDown = vi.hoisted(() => vi.fn(async () => {}))

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }),
  cookies: async () => jar,
}))
vi.mock("next/cache", () => ({ revalidatePath }))
vi.mock("next/server", () => ({ after: (task: () => unknown) => task() }))
vi.mock("../notify", () => ({ notifyTakenDown }))
vi.mock("@/lib/auth/server", () => ({
  getViewer: async () => viewer.current,
  getAudience: async () => (viewer.current ? "screener" : "public"),
}))
vi.mock("@/lib/data", async () => {
  const { NotFoundError } = await import("@/lib/data/repository")
  return { store, NotFoundError }
})
vi.mock("@/lib/submissions/captcha", () => ({ verifyCaptcha: async () => captcha.ok }))

const { sendReport } = await import("../actions")

const form = {
  target: { type: "point" as const, id: "pt_1" },
  reason: "personal-info" as const,
  justification: "It shows the front door of my house.",
  captchaToken: "tok",
}
const reported = () => store.moderation.report.mock.calls.at(-1) as unknown as [Record<string, unknown>]

beforeEach(() => {
  vi.clearAllMocks()
  captcha.ok = true
  viewer.current = null
  jar.values.clear()
  store.points.detail.mockResolvedValue(visiblePoint)
})

describe("sendReport", () => {
  it("records a public report under a hashed cookie id and the day's IP hash", async () => {
    expect(await sendReport(form)).toEqual({ ok: true, data: { status: "recorded" } })
    const [input] = reported()
    expect(input).toMatchObject({ target: form.target, reason: "personal-info", spam: false })
    expect(input.reporterKey).toMatch(/^anon:[0-9a-f]{32}$/)
    expect(input.ipHash).toMatch(/^[0-9a-f]{32}$/)
    expect(JSON.stringify(input)).not.toContain("203.0.113.7")
    // The cookie is set once and reused: the same person next time.
    expect(jar.set).toHaveBeenCalledOnce()
    const [, id, options] = jar.set.mock.calls[0] as unknown as [string, string, Record<string, unknown>]
    expect(input.reporterKey).not.toContain(id)
    expect(options).toMatchObject({ httpOnly: true, sameSite: "lax" })
    await sendReport(form)
    expect(jar.set).toHaveBeenCalledOnce()
    expect(reported()[0].reporterKey).toBe(input.reporterKey)
  })

  it("replaces a cookie that isn't one of ours", async () => {
    jar.values.set("voice_reporter", "../../etc")
    await sendReport(form)
    expect(jar.set).toHaveBeenCalledOnce()
  })

  it("limits reports per person and per IP before the captcha", async () => {
    store.limits.hit.mockResolvedValueOnce({ allowed: true, count: 1, retryAfterSeconds: 0 })
    store.limits.hit.mockResolvedValueOnce({ allowed: false, count: 6, retryAfterSeconds: 5 * 3600 })
    captcha.ok = false
    expect(await sendReport(form)).toMatchObject({ ok: false, error: expect.stringMatching(/try again in 5 hours/) })
    const keys = store.limits.hit.mock.calls.map((c) => (c as unknown as [string])[0])
    expect(keys[0]).toMatch(/^report:anon:/)
    expect(keys[1]).toMatch(/^report-ip:[0-9a-f]{32}$/)
    expect(store.moderation.report).not.toHaveBeenCalled()
  })

  it("needs the captcha", async () => {
    captcha.ok = false
    expect(await sendReport(form)).toMatchObject({ ok: false, error: expect.stringMatching(/person/) })
    expect(store.moderation.report).not.toHaveBeenCalled()
  })

  it("checks the text", async () => {
    const res = await sendReport({ ...form, justification: "  bad  " })
    expect(res).toMatchObject({ ok: false, fieldErrors: { justification: [expect.stringMatching(/sentence/)] } })
    await sendReport({ ...form, justification: "Buy now at https://a.example.com and https://b.example.com today" })
    expect(reported()[0]).toMatchObject({ spam: true })
  })

  it("doesn't take reports from staff on submissions that aren't accepted", async () => {
    viewer.current = { id: "usr_admin", role: "admin" }
    for (const status of ["submitted", "rejected"]) {
      store.points.detail.mockResolvedValue({ point: { ...visiblePoint.point, status } })
      expect(await sendReport(form)).toMatchObject({ ok: false, error: expect.stringMatching(/isn't accepted/) })
    }
    expect(store.moderation.report).not.toHaveBeenCalled()
    store.points.detail.mockResolvedValue({ point: { ...visiblePoint.point, status: "accepted" } })
    expect(await sendReport(form)).toMatchObject({ ok: true })
  })

  it("only takes reports on what the reporter can see", async () => {
    store.points.detail.mockResolvedValue(null)
    expect(await sendReport(form)).toMatchObject({ ok: false, error: expect.stringMatching(/isn't available/) })
    expect(store.points.detail).toHaveBeenCalledWith("pt_1", { audience: "public" })

    store.stories.getDetail.mockResolvedValueOnce(null)
    expect(await sendReport({ ...form, target: { type: "story", id: "sty_x" } })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/story isn't available/),
    })
    expect(store.moderation.report).not.toHaveBeenCalled()
  })

  it("says so when the person already reported it", async () => {
    store.moderation.report.mockResolvedValueOnce({ status: "duplicate" })
    expect(await sendReport(form)).toEqual({ ok: true, data: { status: "duplicate" } })
  })

  it("drops cached pages and emails moderators when a report takes something down", async () => {
    await sendReport(form)
    expect(revalidatePath).not.toHaveBeenCalled()
    expect(notifyTakenDown).not.toHaveBeenCalled()
    store.moderation.report.mockResolvedValueOnce({ status: "recorded", held: true, report: {} })
    await sendReport(form)
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout")
    expect(notifyTakenDown).toHaveBeenCalledWith({
      target: form.target,
      title: "The bridge",
      reason: "personal-info",
      queueUrl: expect.stringMatching(/\/admin\/review\/reports$/),
    })
  })

  it("lets staff report without the captcha, limits or spam checks", async () => {
    viewer.current = { id: "usr_ada", role: "curator" }
    captcha.ok = false
    await sendReport({
      ...form,
      captchaToken: undefined,
      justification: "See https://a.example.com and https://b.example.com",
    })
    expect(store.limits.hit).not.toHaveBeenCalled()
    expect(jar.set).not.toHaveBeenCalled()
    expect(reported()[0]).toMatchObject({ reporterKey: "staff:usr_ada", spam: false })
    expect(store.points.detail).toHaveBeenCalledWith("pt_1", { audience: "screener" })
  })
})
