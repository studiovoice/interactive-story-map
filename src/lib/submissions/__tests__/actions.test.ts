/**
 * The public form's actions: rate limit, captcha and upload ticket checks, with the store, the
 * bucket and Turnstile mocked. The ticket and IP hashing are the real ones.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const store = vi.hoisted(() => ({
  limits: { hit: vi.fn(async () => ({ allowed: true, count: 1, retryAfterSeconds: 0 })) },
  points: { create: vi.fn(async () => ({ id: "pt_new" })) },
}))
const captcha = vi.hoisted(() => ({ ok: true }))
const requestHeaders = vi.hoisted(() => ({ current: new Headers({ "x-forwarded-for": "203.0.113.7" }) }))
const saveWithStoredMedia = vi.hoisted(() =>
  vi.fn(async (_s: unknown, _m: unknown, media: unknown[], _p: unknown, save: (m: unknown[]) => unknown) =>
    save(media.map((m) => ({ ...(m as object), storageKey: "points/moved" }))),
  ),
)

vi.mock("next/headers", () => ({ headers: async () => requestHeaders.current }))
vi.mock("@/lib/data", async () => {
  const { NotFoundError, WorkflowError } = await import("@/lib/data/repository")
  return { store, NotFoundError, WorkflowError }
})
vi.mock("@/lib/data/drizzle/client", () => ({ getDb: () => ({}) }))
vi.mock("@/lib/storage", () => ({ getStorage: () => ({ canUpload: true }), mediaMaxBytes: () => 1000 }))
vi.mock("@/lib/storage/media", async (original) => {
  const real = await original<typeof import("@/lib/storage/media")>()
  return {
    ...real,
    createMediaUpload: vi.fn(async (_s: unknown, _max: number, req: { fileName: string }) => ({
      asset: {
        id: `med_${req.fileName}`,
        kind: "image",
        source: "storage",
        storageKey: `tmp/med_${req.fileName}/image.jpg`,
      },
      upload: { url: "https://bucket/put", method: "PUT", headers: {} },
    })),
    saveWithStoredMedia,
  }
})
vi.mock("../captcha", () => ({ verifyCaptcha: async () => captcha.ok }))
vi.mock("@/lib/jobs/run", () => ({ afterSave: () => {}, trueSpotPlace: async () => undefined }))

const { startGuestbookEntry, startSubmission, submitGuestbookEntry, submitPoint } = await import("../actions")
const { TERMS_VERSION } = await import("@/lib/legal/terms")

const form = {
  title: "Crowd on the bridge",
  location: [-73.99, 40.7] as [number, number],
  agreedToTerms: true as const,
}
const photo = { fileName: "a", mimeType: "image/jpeg", size: 10 }

async function started(files = [photo]) {
  const res = await startSubmission({ captchaToken: "tok", files })
  if (!res.ok) throw new Error(res.error)
  return res.data
}

beforeEach(() => {
  vi.clearAllMocks()
  captcha.ok = true
  requestHeaders.current = new Headers({ "x-forwarded-for": "203.0.113.7" })
})

describe("startSubmission", () => {
  it("rate limits by hashed IP before checking the captcha", async () => {
    await started()
    const [key] = store.limits.hit.mock.calls[0] as unknown as [string]
    expect(key).toMatch(/^submit:[0-9a-f]{32}$/)
    expect(key).not.toContain("203.0.113.7")

    store.limits.hit.mockResolvedValueOnce({ allowed: false, count: 6, retryAfterSeconds: 600 })
    captcha.ok = false
    expect(await startSubmission({ captchaToken: "tok", files: [] })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/try again in 10 minutes/),
    })
  })

  it("refuses a failed captcha and issues no uploads", async () => {
    captcha.ok = false
    expect(await startSubmission({ captchaToken: "bad", files: [photo] })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/check that you're a person/),
    })
    const { createMediaUpload } = await import("@/lib/storage/media")
    expect(createMediaUpload).not.toHaveBeenCalled()
  })

  it("takes one file", async () => {
    const two = [photo, { ...photo, fileName: "b" }]
    expect(await startSubmission({ captchaToken: "tok", files: two })).toMatchObject({ ok: false })
  })
})

describe("submitPoint", () => {
  it("saves a public submission with the terms version and the IP hash", async () => {
    const { ticket, uploads } = await started()
    const media = uploads.map(({ asset }) => ({ id: asset.id, kind: asset.kind, storageKey: asset.storageKey }))
    expect(await submitPoint(ticket, { ...form, media })).toEqual({ ok: true, data: undefined })
    expect(store.limits.hit).toHaveBeenLastCalledWith(expect.stringMatching(/^ticket:tkt_/), expect.anything())
    const [input, origin] = store.points.create.mock.calls[0] as unknown as [Record<string, unknown>, object]
    expect(origin).toEqual({
      source: "public",
      termsVersion: TERMS_VERSION,
      submitterHash: expect.stringMatching(/^[0-9a-f]{32}$/),
    })
    expect(input).toMatchObject({ title: "Crowd on the bridge", media: [{ id: "med_a", storageKey: "points/moved" }] })
    expect(input.agreedToTerms).toBeUndefined()
  })

  it("only accepts the ticket's own files", async () => {
    const { ticket } = await started()
    const other = { id: "med_b", kind: "image" as const, storageKey: "tmp/med_b/image.jpg" }
    expect(await submitPoint(ticket, { ...form, media: [other] })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/isn't valid/),
    })
    expect(store.points.create).not.toHaveBeenCalled()
  })

  it("refuses a forged or reused ticket, and needs the terms", async () => {
    expect(await submitPoint("nope.nope", form)).toMatchObject({ ok: false, error: expect.stringMatching(/timed out/) })
    const { ticket } = await started([])
    expect(await submitPoint(ticket, { ...form, agreedToTerms: false as never })).toMatchObject({
      ok: false,
      fieldErrors: { agreedToTerms: ["Agree to the terms to send your submission"] },
    })
    store.limits.hit.mockResolvedValueOnce({ allowed: false, count: 2, retryAfterSeconds: 100 })
    expect(await submitPoint(ticket, form)).toMatchObject({ ok: false, error: expect.stringMatching(/already sent/) })
    expect(store.points.create).not.toHaveBeenCalled()
  })

  it("shifts a hidden spot the same way each time it's sent", async () => {
    const hidden = { ...form, locationPrecision: "obscured" as const, locationRadiusM: 500 }
    await submitPoint((await started([])).ticket, hidden)
    await submitPoint((await started([])).ticket, { ...hidden, title: "Another photo" })
    const shifts = store.points.create.mock.calls.map(
      (c) => (c as unknown as [unknown, unknown, { shift: object }])[2].shift,
    )
    expect(shifts[0]).toEqual({ distance: expect.any(Number), bearing: expect.any(Number) })
    expect(shifts[1]).toEqual(shifts[0])
  })

  it("drops fields the public can't set", async () => {
    const { ticket } = await started([])
    await submitPoint(ticket, { ...form, ...({ tags: ["x"], status: "accepted" } as object) })
    const [input] = store.points.create.mock.calls[0] as unknown as [Record<string, unknown>]
    expect(input).not.toHaveProperty("tags")
    expect(input).not.toHaveProperty("status")
  })
})

describe("the guestbook", () => {
  const sign = { message: "Loved it", agreedToTerms: true as const }
  async function opened(photoSize: number | null = null) {
    const res = await startGuestbookEntry({ captchaToken: "tok", photoSize })
    if (!res.ok) throw new Error(res.error)
    return res.data
  }

  it("needs the captcha, but isn't rate limited", async () => {
    await opened()
    expect(store.limits.hit).not.toHaveBeenCalled()
    captcha.ok = false
    expect(await startGuestbookEntry({ captchaToken: "bad", photoSize: 10 })).toMatchObject({ ok: false })
  })

  it("saves an entry at the gallery, signed with the name if there is one", async () => {
    const { ticket, uploads } = await opened(10)
    const photo = { id: uploads[0].asset.id, storageKey: uploads[0].asset.storageKey! }
    expect(await submitGuestbookEntry(ticket, { ...sign, name: " Ana ", photo })).toMatchObject({ ok: true })
    expect(await submitGuestbookEntry((await opened()).ticket, sign)).toMatchObject({ ok: true })
    const [[input, origin], [unsigned]] = store.points.create.mock.calls as unknown as [object, object][]
    expect(input).toMatchObject({
      title: "Ana",
      description: "Loved it",
      placeName: "Gould Gallery",
      capturedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
      media: [{ kind: "image", storageKey: "points/moved" }],
    })
    expect(origin).toMatchObject({ source: "public", guestbook: "gould-gallery", termsVersion: TERMS_VERSION })
    expect(unsigned).toMatchObject({ title: "A visitor", media: [] })
  })

  it("needs a photo or a message, and the ticket's own photo", async () => {
    const { ticket } = await opened()
    expect(await submitGuestbookEntry(ticket, { ...sign, message: " " })).toMatchObject({
      ok: false,
      fieldErrors: { message: ["Add a photo or write something"] },
    })
    const photo = { id: "med_other", storageKey: "tmp/med_other/image.jpg" }
    expect(await submitGuestbookEntry(ticket, { ...sign, photo })).toMatchObject({ ok: false })
    expect(store.points.create).not.toHaveBeenCalled()
  })

  it("keeps its tickets apart from the Share form's, which is rate limited", async () => {
    expect(await submitPoint((await opened()).ticket, form)).toMatchObject({ ok: false })
    expect(await submitGuestbookEntry((await started([])).ticket, sign)).toMatchObject({ ok: false })
    expect(store.points.create).not.toHaveBeenCalled()
  })
})
