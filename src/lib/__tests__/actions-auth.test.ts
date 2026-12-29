/**
 * Every server action checks who's calling before it does anything. Server actions are public
 * endpoints (anyone can POST to them), so this is the real protection, not the hidden buttons.
 *
 * The session lookup and the store are mocked; the permission logic (`getViewer`,
 * `requirePermission`, `can`) is the real one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Role } from "@/lib/auth/permissions"

const session = vi.hoisted(() => ({
  current: null as null | { user: Record<string, unknown>; session: { createdAt: Date } },
}))
/** Better Auth's admin endpoints (the user-management actions call them). */
const authApi = vi.hoisted(() => ({
  getUser: vi.fn(async ({ query }: { query: { id: string } }) => ({
    id: query.id,
    email: "someone@example.org",
    role: "curator",
  })),
  createUser: vi.fn(async () => ({ user: { id: "usr_new" } })),
  setRole: vi.fn(async () => ({})),
  banUser: vi.fn(async () => ({})),
  unbanUser: vi.fn(async () => ({})),
  revokeUserSessions: vi.fn(async () => ({})),
  createVerificationOTP: vi.fn(async () => "123456"),
}))
const sendEmail = vi.hoisted(() => vi.fn(async () => {}))
const deleteStoredMedia = vi.hoisted(() => vi.fn(async () => {}))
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
      screen: vi.fn(async (ids: string[]) => ids.slice(0, 1).map((id) => ({ ...point, id }))),
      restore: vi.fn(async () => point),
      retryProcessing: vi.fn(async () => 1),
      deleteSubmissions: vi.fn(async (ids: string[]) =>
        ids.map((id) => ({
          ...point,
          id,
          media: [{ id: "med_1", kind: "image", url: "", storageKey: "points/med_1/a.jpg" }],
        })),
      ),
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
      setFeatured: vi.fn(async () => {}),
    },
    audit: {
      record: vi.fn(async () => ({})),
    },
    moderation: {
      decide: vi.fn(async () => ({ deleted: null })),
      hold: vi.fn(async () => {}),
    },
  }
})

vi.mock("@/lib/auth/config", async (original) => ({
  ...(await original()),
  createAuth: () => ({ api: { getSession: async () => session.current, ...authApi } }),
}))
vi.mock("@/lib/auth/email", async (original) => ({ ...(await original()), sendEmail }))
vi.mock("next/server", async (original) => ({ ...(await original()), after: (task: Promise<unknown>) => task }))
vi.mock("@/lib/data/drizzle/client", () => ({ getDb: () => ({}) }))
const appJobs = vi.hoisted(() => ({ afterSave: vi.fn(), trueSpotPlace: vi.fn(async () => undefined) }))
vi.mock("@/lib/jobs/run", () => appJobs)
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
  deleteStoredMedia,
  removedStorageKeys: (media: { storageKey?: string }[]) => media.map((m) => m.storageKey),
}))

const actions = await import("@/lib/actions")

function signInAs(role: Role | null, extra: Record<string, unknown> = {}, signedInAt = new Date()) {
  session.current = role
    ? {
        user: { id: `usr_${role}`, name: role, email: `${role}@example.org`, role, banned: false, ...extra },
        session: { createdAt: signedInAt },
      }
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
  setFeaturedStories: () => actions.setFeaturedStories(["sty_1"]),
  screenSubmissions: () => actions.screenSubmissions(["pt_1"], { accept: true }),
  restoreSubmission: () => actions.restoreSubmission("pt_1"),
  deleteSubmissions: () => actions.deleteSubmissions(["pt_1"]),
  retrySubmissionProcessing: () => actions.retrySubmissionProcessing("pt_1"),
  decideModeration: () => actions.decideModeration({ type: "point", id: "pt_1" }, { action: "keep" }),
  holdContent: () => actions.holdContent({ type: "story", id: "sty_1" }, "Shows a home address"),
  inviteUser: () => actions.inviteUser({ email: "new@example.org", role: "curator" }),
  setUserRole: () => actions.setUserRole("usr_other", "admin"),
  banUser: () => actions.banUser("usr_other"),
  unbanUser: () => actions.unbanUser("usr_other"),
  endUserSessions: () => actions.endUserSessions("usr_other"),
  createUserSignInLink: () => {
    vi.stubEnv("SIGN_IN_DELIVERY", "links") // only offered without email
    return actions.createUserSignInLink("usr_other")
  },
}

/** Who may call what (docs/content-workflow.md, "Roles"). */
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
  setFeaturedStories: ["admin"],
  screenSubmissions: ["admin"],
  restoreSubmission: ["admin"],
  deleteSubmissions: ["admin"],
  retrySubmissionProcessing: ["admin"],
  decideModeration: ["admin"],
  holdContent: ["admin"],
  inviteUser: ["admin"],
  setUserRole: ["admin"],
  banUser: ["admin"],
  unbanUser: ["admin"],
  endUserSessions: ["admin"],
  createUserSignInLink: ["admin"],
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => vi.unstubAllEnvs())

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

  it("features up to four different stories", async () => {
    signInAs("admin")
    expect(await actions.setFeaturedStories(["a", "b", "c", "d", "e"])).toMatchObject({ ok: false })
    expect(await actions.setFeaturedStories(["a", "a"])).toMatchObject({ ok: false })
    expectNoWrites()
    expect(await actions.setFeaturedStories([])).toMatchObject({ ok: true })
    expect(store.stories.setFeatured).toHaveBeenCalledWith([])
  })

  it("moderates as the admin, and deletes a removed point's files", async () => {
    signInAs("admin")
    const target = { type: "point" as const, id: "pt_1" }
    expect(await actions.decideModeration(target, { action: "remove", note: "  " })).toMatchObject({
      ok: false,
      error: "Say why it's removed",
    })
    store.moderation.decide.mockResolvedValueOnce({
      deleted: { id: "pt_1", media: [{ storageKey: "points/med_1/a.jpg" }] },
    } as never)
    await actions.decideModeration(target, { action: "remove", note: "Home address", deleteNow: true })
    expect(store.moderation.decide).toHaveBeenCalledWith(target, {
      action: "remove",
      note: "Home address",
      deleteNow: true,
      by: "usr_admin",
    })
    expect(deleteStoredMedia).toHaveBeenCalledWith({}, ["points/med_1/a.jpg"])
  })

  it("records the staff member who created a point", async () => {
    signInAs("curator")
    await actions.createPoint(pointInput)
    expect(store.points.create).toHaveBeenCalledWith(
      expect.anything(),
      { source: "staff", createdBy: "usr_curator" },
      { place: undefined },
    )
    // Its place lookup runs after the response.
    expect(appJobs.afterSave).toHaveBeenCalled()
  })

  it("names an obscured point's area from its true spot, before it's shifted", async () => {
    signInAs("admin")
    const place = {
      neighbourhood: "Seaport",
      city: "New York",
      region: "New York",
      country: "United States",
      countryCode: "US",
    }
    appJobs.trueSpotPlace.mockResolvedValueOnce(place as never)
    await actions.createPoint({ ...pointInput, locationPrecision: "obscured", locationRadiusM: 500 })
    expect(appJobs.trueSpotPlace).toHaveBeenLastCalledWith(expect.objectContaining({ locationPrecision: "obscured" }))
    expect(store.points.create).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ place }),
    )
  })

  it("shifts a staff member's hidden spot the same way each time, and differently for others", async () => {
    const hidden = { ...pointInput, locationPrecision: "obscured" as const, locationRadiusM: 500 }
    signInAs("curator")
    await actions.createPoint(hidden)
    await actions.createPoint({ ...hidden, title: "Another photo" })
    signInAs("admin")
    await actions.createPoint(hidden)
    const [first, second, other] = store.points.create.mock.calls.map(
      (c) => (c as unknown as [unknown, unknown, { shift: object }])[2].shift,
    )
    expect(first).toEqual({ distance: expect.any(Number), bearing: expect.any(Number) })
    expect(second).toEqual(first)
    expect(other).not.toEqual(first)

    // Hiding an existing point there moves it the same way too.
    await actions.updatePoint("pt_1", hidden)
    const [, , options] = store.points.update.mock.calls[0] as unknown as [unknown, unknown, { shift: object }]
    expect(options.shift).toEqual(other)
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

describe("staff accounts", () => {
  const dayAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000)

  it("needs a sign-in from the last day, except to end sessions", async () => {
    signInAs("admin", {}, dayAgo(25))
    for (const name of ["inviteUser", "setUserRole", "banUser", "unbanUser"]) {
      expect(await calls[name](), name).toMatchObject({ ok: false, error: expect.stringMatching(/sign in again/) })
    }
    expectNoWrites()
    expect(await calls.endUserSessions()).toMatchObject({ ok: true })

    signInAs("admin", {}, dayAgo(23))
    expect(await calls.banUser()).toMatchObject({ ok: true })
  })

  it("refuses changes to your own account", async () => {
    signInAs("admin")
    for (const res of [
      await actions.setUserRole("usr_admin", "curator"),
      await actions.banUser("usr_admin"),
      await actions.unbanUser("usr_admin"),
      await actions.endUserSessions("usr_admin"),
    ]) {
      expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/your own/) })
    }
    expectNoWrites()
  })

  it("invites by email, sends the sign-in link and logs it", async () => {
    signInAs("admin")
    expect(await actions.inviteUser({ email: "  New@Example.org ", role: "admin" })).toMatchObject({
      ok: true,
      data: { id: "usr_new" },
    })
    expect(authApi.createUser).toHaveBeenCalledWith(
      expect.objectContaining({ body: { email: "new@example.org", name: "new", role: "admin" } }),
    )
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "new@example.org",
        text: expect.stringMatching(/as an admin[^]*sign-in\?email=new%40example.org/),
      }),
    )
    expect(store.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: "usr_admin", action: "user.invite", entityType: "user", entityId: "usr_new" }),
    )

    vi.clearAllMocks()
    expect(await actions.inviteUser({ email: "not an email", role: "curator" })).toMatchObject({
      ok: false,
      fieldErrors: { email: ["Enter an email address"] },
    })
    expect(await actions.inviteUser({ email: "a@b.org", role: "owner" as Role })).toMatchObject({ ok: false })
    expectNoWrites()
  })

  describe("without email (SIGN_IN_DELIVERY=links)", () => {
    beforeEach(() => vi.stubEnv("SIGN_IN_DELIVERY", "links"))

    it("invites with a sign-in link instead of an email, and logs the link", async () => {
      vi.stubEnv("BETTER_AUTH_URL", "https://map.example.org")
      signInAs("admin")
      expect(await actions.inviteUser({ email: "New@Example.org", role: "curator" })).toMatchObject({
        ok: true,
        data: { id: "usr_new", signInLink: "https://map.example.org/sign-in#email=new%40example.org&code=123456" },
      })
      expect(authApi.createVerificationOTP).toHaveBeenCalledWith({
        body: { email: "new@example.org", type: "sign-in" },
      })
      expect(sendEmail).not.toHaveBeenCalled()
      expect(store.audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: "user.invite" }))
      expect(store.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: "user.sign_in_link", entityId: "usr_new" }),
      )
    })

    it("makes a sign-in link for someone else, after a fresh sign-in, and logs it", async () => {
      signInAs("admin")
      const res = await actions.createUserSignInLink("usr_other")
      expect(res).toMatchObject({
        ok: true,
        data: { signInLink: expect.stringMatching(/\/sign-in#email=someone%40example.org&code=123456$/) },
      })
      expect(store.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "user.sign_in_link",
          entityId: "usr_other",
          details: { email: "someone@example.org" },
        }),
      )

      vi.clearAllMocks()
      expect(await actions.createUserSignInLink("usr_admin")).toMatchObject({
        ok: false,
        error: expect.stringMatching(/yourself/),
      })
      authApi.getUser.mockResolvedValueOnce({
        id: "usr_other",
        email: "someone@example.org",
        role: "curator",
        banned: true,
      } as never)
      expect(await actions.createUserSignInLink("usr_other")).toMatchObject({
        ok: false,
        error: expect.stringMatching(/disabled/),
      })
      signInAs("admin", {}, dayAgo(25))
      expect(await actions.createUserSignInLink("usr_other")).toMatchObject({
        ok: false,
        error: expect.stringMatching(/sign in again/),
      })
      expect(authApi.createVerificationOTP).not.toHaveBeenCalled()
      expectNoWrites()
    })
  })

  it("makes no sign-in links when codes are emailed", async () => {
    signInAs("admin")
    expect(await actions.createUserSignInLink("usr_other")).toMatchObject({
      ok: false,
      error: expect.stringMatching(/emailed/),
    })
    expect(authApi.createVerificationOTP).not.toHaveBeenCalled()
  })

  it("logs role changes and bans with what changed", async () => {
    signInAs("admin")
    await actions.setUserRole("usr_other", "admin")
    expect(authApi.setRole).toHaveBeenCalledWith(
      expect.objectContaining({ body: { userId: "usr_other", role: "admin" } }),
    )
    expect(store.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "user.set_role",
        details: { email: "someone@example.org", from: "curator", to: "admin" },
      }),
    )

    vi.clearAllMocks()
    await actions.setUserRole("usr_other", "curator") // already a curator
    expectNoWrites()

    await actions.banUser("usr_other", "  Left the project ")
    expect(authApi.banUser).toHaveBeenCalledWith(
      expect.objectContaining({ body: { userId: "usr_other", banReason: "Left the project" } }),
    )
    expect(store.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "user.ban", note: "Left the project" }),
    )
  })

  it("passes on Better Auth's refusals", async () => {
    signInAs("admin")
    const { APIError } = await import("better-auth/api")
    authApi.createUser.mockRejectedValueOnce(
      new APIError("BAD_REQUEST", { message: "User already exists. Use another email." }),
    )
    expect(await calls.inviteUser()).toMatchObject({ ok: false, error: "User already exists. Use another email." })
    expect(store.audit.record).not.toHaveBeenCalled()
  })
})

describe("screening", () => {
  it("screens in bulk as the viewer, and says how many were already done", async () => {
    signInAs("admin")
    expect(await actions.screenSubmissions(["pt_1", "pt_2"], { accept: false, reason: " Spam " })).toMatchObject({
      ok: true,
      data: { done: 1, skipped: 1 },
    })
    expect(store.points.screen).toHaveBeenCalledWith(["pt_1", "pt_2"], {
      accept: false,
      by: "usr_admin",
      reason: "Spam",
    })
  })

  it("needs a reason to reject, and at least one submission", async () => {
    signInAs("admin")
    expect(await actions.screenSubmissions(["pt_1"], { accept: false, reason: " " })).toMatchObject({
      ok: false,
      fieldErrors: { reason: ["Say why it's rejected"] },
    })
    expect(await actions.screenSubmissions([], { accept: true })).toMatchObject({ ok: false })
    expectNoWrites()
  })

  it("deletes spam with its files", async () => {
    signInAs("admin")
    await actions.deleteSubmissions(["pt_1", "pt_2"])
    expect(store.points.deleteSubmissions).toHaveBeenCalledWith(["pt_1", "pt_2"], "usr_admin", "Deleted as spam")
    expect(deleteStoredMedia).toHaveBeenCalledWith(expect.anything(), ["points/med_1/a.jpg", "points/med_1/a.jpg"])
  })
})

/** The mocked point, with these files. */
function withMedia(...media: object[]) {
  return { id: "pt_1", media, source: "staff", createdBy: null } as never
}

function expectNoWrites() {
  for (const [method, fn] of Object.entries(authApi)) {
    if (method !== "getUser") expect(fn, method).not.toHaveBeenCalled()
  }
  expect(sendEmail).not.toHaveBeenCalled()
  for (const repo of Object.values(store)) {
    for (const [method, fn] of Object.entries(repo)) {
      if (method === "get" || method === "listByCollection") continue
      expect(fn, method).not.toHaveBeenCalled()
    }
  }
}
