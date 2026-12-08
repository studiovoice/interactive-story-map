/**
 * The media route only redirects to a file when the viewer may see its point (the store decides,
 * per audience), and `tmp/` uploads only to staff. Everything else is a 404 that doesn't say whether
 * the file exists. The store and session are mocked; the store's rule has its own contract tests.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const viewer = vi.hoisted(() => ({ current: null as null | { id: string; role: string } }))
const owners = vi.hoisted(() => ({
  // Which media ids each audience may see.
  public: new Set(["med_publicpublic"]),
  staff: new Set(["med_publicpublic", "med_draftdraftdr"]),
}))
const mediaOwner = vi.hoisted(() =>
  vi.fn(async (mediaId: string, { audience }: { audience: "public" | "staff" }) =>
    owners[audience].has(mediaId) ? "pt_1" : null,
  ),
)

vi.mock("@/lib/auth/server", () => ({
  getViewer: async () => viewer.current,
  getAudience: async () => (viewer.current ? "staff" : "public"),
}))
vi.mock("@/lib/data", () => ({ store: { points: { mediaOwner } } }))
vi.mock("@/lib/storage", () => ({
  getStorage: () => ({ canUpload: true, getReadUrl: async (key: string) => `https://bucket.test/${key}?signed` }),
}))
vi.mock("next/server", () => ({ connection: async () => {} }))

const { GET } = await import("@/app/api/media/[...key]/route")
const get = (key: string) => GET({} as never, { params: Promise.resolve({ key: key.split("/") }) } as never)

describe("media route", () => {
  beforeEach(() => {
    viewer.current = null
    mediaOwner.mockClear()
  })

  it("serves files of public points to everyone", async () => {
    const res = await get("points/med_publicpublic/image.jpg")
    expect(res.status).toBe(302)
    expect(res.headers.get("Location")).toBe("https://bucket.test/points/med_publicpublic/image.jpg?signed")
    expect(res.headers.get("Cache-Control")).toMatch(/^private/)
    expect(mediaOwner).toHaveBeenCalledWith("med_publicpublic", { audience: "public" })
  })

  it("hides files of points the public may not see, but serves them to staff", async () => {
    expect((await get("points/med_draftdraftdr/image.jpg")).status).toBe(404)
    viewer.current = { id: "usr_1", role: "curator" }
    expect((await get("points/med_draftdraftdr/image.jpg")).status).toBe(302)
    expect(mediaOwner).toHaveBeenLastCalledWith("med_draftdraftdr", { audience: "staff" })
  })

  it("serves uploads in progress (tmp/) only to staff", async () => {
    expect((await get("tmp/med_uploadupload/image.jpg")).status).toBe(404)
    viewer.current = { id: "usr_1", role: "admin" }
    expect((await get("tmp/med_uploadupload/image.jpg")).status).toBe(302)
    expect(mediaOwner).not.toHaveBeenCalled()
  })

  it("answers 404 for unknown files and keys that aren't ours", async () => {
    viewer.current = { id: "usr_1", role: "admin" }
    expect((await get("points/med_unknownunkno/image.jpg")).status).toBe(404)
    for (const key of ["../etc/passwd", "points/not-a-media-id/x.jpg", "other/med_publicpublic/x.jpg"]) {
      expect((await get(key)).status, key).toBe(404)
    }
  })
})
