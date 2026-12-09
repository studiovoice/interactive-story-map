/**
 * Every server action checks who's calling before it does anything. Server actions are public
 * endpoints (anyone can POST to them), so this is the real protection, not the hidden buttons.
 *
 * The session lookup and the store are mocked; the permission logic (`getViewer`,
 * `requirePermission`, `can`) is the real one.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Role } from "@/lib/auth/permissions"

const session = vi.hoisted(() => ({ current: null as null | { user: Record<string, unknown> } }))
const store = vi.hoisted(() => {
  const point = { id: "pt_1", media: [], source: "staff", createdBy: null }
  // A draft the curator started (so they may delete it).
  const story = { id: "sty_1", title: "A story", status: "draft", createdBy: "usr_curator" }
  return {
    points: {
      create: vi.fn(async () => point),
      get: vi.fn(async () => point),
      update: vi.fn(async () => point),
      delete: vi.fn(async () => {}),
    },
    collections: {
      create: vi.fn(async () => ({ id: "col_1" })),
      update: vi.fn(async () => ({ id: "col_1" })),
      delete: vi.fn(async () => {}),
    },
    stories: {
      get: vi.fn(async () => story),
      create: vi.fn(async () => story),
      update: vi.fn(async () => story),
      delete: vi.fn(async () => {}),
      saveChapters: vi.fn(async () => story),
      listByCollection: vi.fn(async () => [story]),
      submit: vi.fn(async () => story),
      review: vi.fn(async () => story),
      withdraw: vi.fn(async () => story),
      publish: vi.fn(async () => story),
    },
    audit: {
      record: vi.fn(async () => ({})),
    },
  }
})

vi.mock("@/lib/auth/config", () => ({ createAuth: () => ({ api: { getSession: async () => session.current } }) }))
vi.mock("@/lib/data/drizzle/client", () => ({ getDb: () => ({}) }))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))
vi.mock("@/lib/data", async () => {
  const { NotFoundError, WorkflowError } = await import("@/lib/data/repository")
  return { store, NotFoundError, WorkflowError }
})
vi.mock("@/lib/storage", () => ({ getStorage: () => ({}), mediaMaxBytes: () => 1000 }))
vi.mock("@/lib/storage/media", () => ({
  MediaError: class extends Error {},
  createMediaUpload: async () => ({ url: "https://bucket/put", asset: {} }),
  saveWithStoredMedia: async (_s: unknown, _m: unknown, media: unknown, _p: unknown, save: (m: unknown) => unknown) =>
    save(media),
  deleteStoredMedia: async () => {},
  removedStorageKeys: () => [],
}))

const actions = await import("@/lib/actions")

function signInAs(role: Role | null, extra: Record<string, unknown> = {}) {
  session.current = role
    ? { user: { id: `usr_${role}`, name: role, email: `${role}@example.org`, role, banned: false, ...extra } }
    : null
}

const pointInput = { title: "A point", location: [-73.99, 40.7] as [number, number] }
const story = { title: "A story" }

/** Each action, called the way the UI calls it. */
const calls: Record<string, () => Promise<{ ok: boolean; error?: string }>> = {
  createPoint: () => actions.createPoint(pointInput),
  updatePoint: () => actions.updatePoint("pt_1", pointInput),
  updatePointMetadata: () =>
    actions.updatePointMetadata("pt_1", {
      tags: ["march"],
      issueIds: [],
      capturedAt: null,
      timePrecision: "approximate",
      spaceTypes: {},
    }),
  deletePoint: () => actions.deletePoint("pt_1"),
  createMediaUpload: () => actions.createMediaUpload({ fileName: "a.jpg", mimeType: "image/jpeg", size: 10 }),
  createCollection: () => actions.createCollection({ title: "C" }),
  updateCollection: () => actions.updateCollection("col_1", { title: "C" }),
  deleteCollection: () => actions.deleteCollection("col_1"),
  createStory: () => actions.createStory({ collectionId: "col_1", ...story }),
  updateStory: () => actions.updateStory("sty_1", story),
  deleteStory: () => actions.deleteStory("sty_1"),
  saveStory: () => actions.saveStory("sty_1", { story, chapters: [] }),
  submitStory: () => actions.submitStory("sty_1"),
  reviewStory: () => actions.reviewStory("sty_1", { approve: true }),
  withdrawStory: () => actions.withdrawStory("sty_1"),
  publishStory: () => actions.publishStory("sty_1"),
}

/** Who may call what (docs/plans/auth-and-roles.md). */
const allowed: Record<string, Role[]> = {
  createPoint: ["curator", "admin"],
  updatePoint: ["admin"],
  updatePointMetadata: ["curator", "admin"],
  deletePoint: ["admin"],
  createMediaUpload: ["curator", "admin"],
  createCollection: ["curator", "admin"],
  updateCollection: ["curator", "admin"],
  deleteCollection: ["curator", "admin"],
  createStory: ["curator", "admin"],
  updateStory: ["curator", "admin"],
  deleteStory: ["curator", "admin"], // a curator: only their own draft (see below)
  saveStory: ["curator", "admin"],
  submitStory: ["curator", "admin"],
  reviewStory: ["admin"],
  withdrawStory: ["curator", "admin"],
  publishStory: ["admin"],
}

beforeEach(() => vi.clearAllMocks())

describe("server actions check permissions", () => {
  it("covers every exported action", () => {
    const exported = Object.keys(actions).filter((k) => typeof (actions as Record<string, unknown>)[k] === "function")
    const tested = new Set(Object.keys(calls))
    expect(exported.filter((k) => !tested.has(k))).toEqual([])
  })

  for (const [name, call] of Object.entries(calls)) {
    describe(name, () => {
      it("refuses the public and changes nothing", async () => {
        signInAs(null)
        const res = await call()
        expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/sign in/i) })
        expectNoWrites()
      })

      for (const role of ["curator", "admin"] as const) {
        const ok = allowed[name].includes(role)
        it(`${ok ? "allows" : "refuses"} a ${role}`, async () => {
          signInAs(role)
          const res = await call()
          if (ok) expect(res).toMatchObject({ ok: true })
          else {
            expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/permission/i) })
            expectNoWrites()
          }
        })
      }

      it("refuses a banned admin", async () => {
        signInAs("admin", { banned: true })
        expect(await call()).toMatchObject({ ok: false })
        expectNoWrites()
      })
    })
  }

  it("records the staff member who created a point", async () => {
    signInAs("curator")
    await actions.createPoint(pointInput)
    expect(store.points.create).toHaveBeenCalledWith(expect.anything(), { source: "staff", createdBy: "usr_curator" })
  })

  it("lets curators change only a point's labels", async () => {
    signInAs("curator")
    const photo = { id: "med_photo", kind: "image", url: "https://example.org/a.jpg", spaceTypeId: "streets" }
    const clip = { id: "med_clip", kind: "video", url: "https://example.org/b.mp4" }
    store.points.get.mockResolvedValueOnce(withMedia(photo, clip))
    await actions.updatePointMetadata("pt_1", {
      tags: ["a"],
      issueIds: ["racism"],
      capturedAt: "2026-03-14T10:05",
      timePrecision: "exact",
      spaceTypes: { med_clip: "bridges" },
      // Not allowed for curators; must be dropped, not saved.
      ...({ title: "Hijacked", location: [0, 0], media: [] } as object),
    })
    expect(store.points.update).toHaveBeenCalledWith("pt_1", {
      tags: ["a"],
      issueIds: ["racism"],
      capturedAt: "2026-03-14T10:05",
      timePrecision: "exact",
      // Only the space type changes; files not mentioned keep theirs.
      media: [photo, { ...clip, spaceTypeId: "bridges" }],
    })
  })

  it("clears a file's space type, and refuses files the point doesn't have", async () => {
    signInAs("curator")
    const photo = { id: "med_photo", kind: "image", url: "https://example.org/a.jpg", spaceTypeId: "streets" }
    const labels = { tags: [], issueIds: [], capturedAt: null, timePrecision: "exact" as const }
    store.points.get.mockResolvedValueOnce(withMedia(photo))
    await actions.updatePointMetadata("pt_1", { ...labels, spaceTypes: { med_photo: null } })
    expect(store.points.update).toHaveBeenLastCalledWith(
      "pt_1",
      expect.objectContaining({ media: [{ ...photo, spaceTypeId: undefined }] }),
    )

    vi.clearAllMocks()
    store.points.get.mockResolvedValueOnce(withMedia(photo))
    expect(
      await actions.updatePointMetadata("pt_1", { ...labels, spaceTypes: { med_other: "streets" } }),
    ).toMatchObject({
      ok: false,
      error: expect.stringMatching(/File med_other/),
    })
    expect(store.points.update).not.toHaveBeenCalled()
  })
})

describe("story review", () => {
  const draftBy = (createdBy: string, status = "draft") => ({ id: "sty_1", title: "S", status, createdBy })

  it("records who started a story, and acts as the viewer", async () => {
    signInAs("curator")
    await actions.createStory({ collectionId: "col_1", title: "S" })
    expect(store.stories.create).toHaveBeenCalledWith(expect.anything(), { createdBy: "usr_curator" })
    await actions.submitStory("sty_1")
    expect(store.stories.submit).toHaveBeenCalledWith("sty_1", "usr_curator")
    await actions.withdrawStory("sty_1")
    expect(store.stories.withdraw).toHaveBeenCalledWith("sty_1", "usr_curator")
    signInAs("admin")
    await actions.publishStory("sty_1")
    expect(store.stories.publish).toHaveBeenCalledWith("sty_1", "usr_admin")
    await actions.reviewStory("sty_1", { approve: false, note: " Add dates " })
    expect(store.stories.review).toHaveBeenCalledWith("sty_1", { approve: false, by: "usr_admin", note: "Add dates" })
  })

  it("needs a note to send a story back", async () => {
    signInAs("admin")
    expect(await actions.reviewStory("sty_1", { approve: false, note: "  " })).toMatchObject({
      ok: false,
      fieldErrors: { note: ["Say what needs to change"] },
    })
    expect(store.stories.review).not.toHaveBeenCalled()
  })

  it("locks a story in review for everyone, and a published one for curators", async () => {
    for (const role of ["curator", "admin"] as const) {
      signInAs(role)
      store.stories.get.mockResolvedValueOnce(draftBy("usr_curator", "in_review"))
      expect(await actions.saveStory("sty_1", { story, chapters: [] })).toMatchObject({
        ok: false,
        error: expect.stringMatching(/waiting for review/),
      })
    }
    signInAs("curator")
    store.stories.get.mockResolvedValueOnce(draftBy("usr_curator", "published"))
    expect(await actions.updateStory("sty_1", story)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Withdraw/),
    })
    expectNoWrites()

    signInAs("admin") // small fixes in place
    store.stories.get.mockResolvedValueOnce(draftBy("usr_curator", "published"))
    expect(await actions.updateStory("sty_1", story)).toMatchObject({ ok: true })
  })

  it("lets curators delete only their own drafts, and logs deletes", async () => {
    signInAs("curator")
    for (const other of [
      draftBy("usr_someone"),
      draftBy("usr_curator", "published"),
      draftBy("usr_curator", "in_review"),
    ]) {
      store.stories.get.mockResolvedValueOnce(other)
      expect(await actions.deleteStory("sty_1")).toMatchObject({
        ok: false,
        error: expect.stringMatching(/permission/),
      })
    }
    expectNoWrites()

    signInAs("admin")
    store.stories.get.mockResolvedValueOnce(draftBy("usr_curator", "published"))
    expect(await actions.deleteStory("sty_1")).toMatchObject({ ok: true })
    expect(store.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: "usr_admin", action: "story.delete", entityId: "sty_1" }),
    )
  })

  it("lets curators delete a collection only when every story in it is their own draft", async () => {
    signInAs("curator")
    store.stories.listByCollection.mockResolvedValueOnce([draftBy("usr_curator"), draftBy("usr_curator", "published")])
    expect(await actions.deleteCollection("col_1")).toMatchObject({ ok: false })
    expectNoWrites()

    signInAs("admin")
    store.stories.listByCollection.mockResolvedValueOnce([draftBy("usr_curator", "published")])
    expect(await actions.deleteCollection("col_1")).toMatchObject({ ok: true })
    expect(store.audit.record).toHaveBeenCalledWith(expect.objectContaining({ note: "Deleted with its collection" }))
  })
})

/** The mocked point, with these files. */
function withMedia(...media: object[]) {
  return { id: "pt_1", media, source: "staff", createdBy: null } as never
}

function expectNoWrites() {
  for (const repo of Object.values(store)) {
    for (const [method, fn] of Object.entries(repo)) {
      if (method === "get" || method === "listByCollection") continue
      expect(fn, method).not.toHaveBeenCalled()
    }
  }
}
