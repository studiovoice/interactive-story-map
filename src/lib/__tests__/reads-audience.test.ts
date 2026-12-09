/**
 * Reads that differ by viewer (draft stories) get their audience from the session, never from the
 * caller: signed-out visitors and banned accounts read as `public`, curators as `staff`, admins as
 * `screener`. What each
 * audience sees is the store's job (the contract tests); this checks the right one is asked for.
 *
 * The session lookup and the store are mocked; `getViewer` / `getAudience` are the real ones.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Role } from "@/lib/auth/permissions"
import type { ReadOptions } from "@/lib/data/repository"

const session = vi.hoisted(() => ({ current: null as null | { user: Record<string, unknown> } }))
const store = vi.hoisted(() => ({
  points: {
    mapList: vi.fn<(opts: ReadOptions) => Promise<never[]>>(async () => []),
    page: vi.fn<(opts: ReadOptions) => Promise<{ rows: never[]; total: number }>>(async () => ({ rows: [], total: 0 })),
    detail: vi.fn<(id: string, opts: ReadOptions) => Promise<unknown>>(async () => ({
      point: { id: "pt_1", source: "staff", createdBy: null },
      usage: [],
    })),
    search: vi.fn<(opts: ReadOptions) => Promise<unknown>>(async () => ({ ids: [], total: 0, top: [] })),
    tags: vi.fn<(opts: ReadOptions) => Promise<never[]>>(async () => []),
  },
  stories: {
    getDetail: vi.fn<(id: string, opts: ReadOptions) => Promise<null>>(async () => null),
    list: vi.fn<(opts: ReadOptions) => Promise<never[]>>(async () => []),
  },
}))

vi.mock("@/lib/auth/config", () => ({ createAuth: () => ({ api: { getSession: async () => session.current } }) }))
vi.mock("@/lib/auth/staff", () => ({ listStaff: async () => [] }))
vi.mock("@/lib/data/drizzle/client", () => ({ getDb: () => ({}) }))
vi.mock("@/lib/data", () => ({ store }))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))
vi.mock("next/server", () => ({ connection: async () => {}, after: () => {} }))

const queries = await import("@/lib/queries")
const pointRoute = await import("@/app/api/points/[pointId]/route")
const searchRoute = await import("@/app/api/points/search/route")

function signInAs(role: Role | null, extra: Record<string, unknown> = {}) {
  session.current = role
    ? { user: { id: `usr_${role}`, name: role, email: "x@example.org", role, banned: false, ...extra } }
    : null
}

/** The audience each read asked the store for, by read. */
async function audiences() {
  await queries.getMapPoints()
  await queries.getPointPage({ q: "x" })
  await queries.getStoryDetail("sty_1")
  await queries.getTags()
  await queries.getStoryList()
  await pointRoute.GET({} as never, { params: Promise.resolve({ pointId: "pt_1" }) } as never)
  await searchRoute.GET({ nextUrl: new URL("http://x/api/points/search?q=bridge") } as never)
  const asked = {
    mapList: store.points.mapList.mock.lastCall?.[0],
    page: store.points.page.mock.lastCall?.[0],
    storyDetail: store.stories.getDetail.mock.lastCall?.[1],
    tags: store.points.tags.mock.lastCall?.[0],
    storyList: store.stories.list.mock.lastCall?.[0],
    pointRoute: store.points.detail.mock.lastCall?.[1],
    searchRoute: store.points.search.mock.lastCall?.[0],
  }
  return Object.fromEntries(Object.entries(asked).map(([read, opts]) => [read, opts?.audience]))
}

/** Every read asked for `audience`. */
const every = (audience: string) =>
  Object.fromEntries(
    ["mapList", "page", "storyDetail", "tags", "storyList", "pointRoute", "searchRoute"].map((r) => [r, audience]),
  )

describe("reads by audience", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    signInAs(null)
  })

  it("read as the public when signed out", async () => {
    expect(await audiences()).toEqual(every("public"))
  })

  it("read as staff for curators, and as screeners for admins (who see submissions)", async () => {
    signInAs("curator")
    expect(await audiences()).toEqual(every("staff"))
    signInAs("admin")
    expect(await audiences()).toEqual(every("screener"))
  })

  it("read as the public for banned accounts and unknown roles", async () => {
    signInAs("admin", { banned: true })
    expect(await audiences()).toEqual(every("public"))
    signInAs("visitor" as Role)
    expect(await audiences()).toEqual(every("public"))
  })

  it("keep the caller from choosing the audience", async () => {
    await queries.getPointPage({ q: "x", audience: "staff" } as never)
    expect(store.points.page.mock.lastCall?.[0]).toMatchObject({ audience: "public" })
  })
})
