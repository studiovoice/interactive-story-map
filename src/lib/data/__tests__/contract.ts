/**
 * Behaviour every `DataStore` driver must have. Each driver's test file calls
 * `describeStoreContract` with a way to get a fresh, empty store.
 */
import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest"
import type { ChapterDraft, PointInput } from "@/lib/domain/schema"
import { NotFoundError, type DataStore } from "@/lib/data/repository"
import { distance } from "@/lib/geo"
import { MIN_OBSCURED_RADIUS } from "@/lib/location"

export type StoreHarness = {
  store: DataStore
  /** Remove every row. */
  reset(): Promise<void>
  /** Load a snapshot (`data/seed.json` format). */
  seed?(snapshot: import("@/lib/data/snapshot").Snapshot): Promise<void>
  close?(): Promise<void>
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Reads as a signed-in staff member (sees drafts). */
const STAFF = { audience: "staff" } as const
const PUBLIC = { audience: "public" } as const

const pointInput = (overrides: Partial<PointInput> = {}): PointInput => ({
  title: "A point",
  location: [-73.99, 40.7],
  ...overrides,
})

export function describeStoreContract(name: string, setup: () => Promise<StoreHarness>) {
  describe(`DataStore contract: ${name}`, () => {
    let h: StoreHarness
    let store: DataStore

    beforeAll(async () => {
      h = await setup()
      store = h.store
    })
    beforeEach(async () => {
      await h.reset()
    })
    afterAll(async () => {
      await h?.close?.()
    })

    /* ───────────── points ───────────── */

    describe("points", () => {
      it("creates a point with defaults and timestamps", async () => {
        const p = await store.points.create(pointInput())
        expect(p.id).toMatch(/^pt_[a-z0-9]{12}$/)
        expect(p).toMatchObject({
          title: "A point",
          description: "",
          location: [-73.99, 40.7],
          locationPrecision: "exact",
          locationRadiusM: null,
          placeName: "",
          capturedAt: null,
          timePrecision: "exact",
          tags: [],
          contributor: "",
          media: [],
          status: "accepted",
          heldAt: null,
          heldReason: null,
          source: "staff",
          createdBy: null,
        })
        expect(p.createdAt).toMatch(ISO)
        expect(p.updatedAt).toBe(p.createdAt)
        expect(await store.points.get(p.id)).toEqual(p)
      })

      it("records where a point came from, and keeps it on updates", async () => {
        const p = await store.points.create(pointInput(), { source: "public", createdBy: null })
        expect(p).toMatchObject({ source: "public", createdBy: null })
        const updated = await store.points.update(p.id, { title: "Renamed" })
        expect(updated).toMatchObject({ title: "Renamed", source: "public", createdBy: null })
        // An update can't change the origin, even if it's smuggled into the input.
        const sneaky = await store.points.update(p.id, { title: "Again", source: "staff" } as never)
        expect(sneaky.source).toBe("public")
      })

      it("starts public submissions as submitted and staff points as accepted", async () => {
        const pub = await store.points.create(pointInput(), { source: "public", createdBy: null })
        const staff = await store.points.create(pointInput(), { source: "staff", createdBy: null })
        expect(pub.status).toBe("submitted")
        expect(staff.status).toBe("accepted")
      })

      it("changes status only through setStatus, without bumping updatedAt", async () => {
        const p = await store.points.create(pointInput(), { source: "public", createdBy: null })
        await sleep(5)
        const accepted = await store.points.setStatus(p.id, "accepted")
        expect(accepted).toMatchObject({ status: "accepted", updatedAt: p.updatedAt })
        // An edit can't change it, even if it's smuggled into the input.
        const edited = await store.points.update(p.id, { title: "Renamed", status: "rejected" } as never)
        expect(edited.status).toBe("accepted")
        await expect(store.points.setStatus(p.id, "published" as never)).rejects.toThrow()
        await expect(store.points.setStatus("pt_missing", "accepted")).rejects.toThrow(NotFoundError)
      })

      it("holds and releases a point, keeping the hold through edits", async () => {
        const p = await store.points.create(pointInput())
        const held = await store.points.setHold(p.id, "Shares personal information")
        expect(held.heldAt).toMatch(ISO)
        expect(held).toMatchObject({ heldReason: "Shares personal information", updatedAt: p.updatedAt })
        expect((await store.points.update(p.id, { title: "Renamed" })).heldReason).toBe("Shares personal information")
        expect(await store.points.setHold(p.id, null)).toMatchObject({ heldAt: null, heldReason: null })
        await expect(store.points.setHold("pt_missing", "x")).rejects.toThrow(NotFoundError)
      })

      it("updates only the metadata fields given, leaving the rest", async () => {
        const p = await store.points.create(pointInput({ title: "Keep me", tags: ["old"], capturedAt: "2026-03-14T10:05" }))
        const updated = await store.points.update(p.id, { tags: ["new"], capturedAt: null, timePrecision: "approximate" })
        expect(updated).toMatchObject({ title: "Keep me", tags: ["new"], capturedAt: null, timePrecision: "approximate" })
        expect(updated.location).toEqual(p.location)
      })

      it("keeps every field exactly as given", async () => {
        const p = await store.points.create(
          pointInput({
            title: "Full",
            description: "Desc",
            location: [2.352222, 48.856613],
            placeName: "Paris",
            capturedAt: "2026-03-14T10:05",
            timePrecision: "approximate",
            tags: ["a", "b c"],
            contributor: "M. R.",
            media: [
              { id: "med_aaaaaaaaaaaa", kind: "video", source: "external", url: "https://x.test/v.mp4", durationSec: 18 },
              {
                id: "med_bbbbbbbbbbbb",
                kind: "image",
                source: "storage",
                storageKey: "points/med_bbbbbbbbbbbb/a.jpg",
                fileName: "a.jpg",
                mimeType: "image/jpeg",
              },
            ],
          }),
        )
        const got = await store.points.get(p.id)
        expect(got).toEqual(p)
        expect(got!.capturedAt).toBe("2026-03-14T10:05")
        expect(got!.location).toEqual([2.352222, 48.856613])
        expect(got!.media).toHaveLength(2)

        const withSeconds = await store.points.create(pointInput({ capturedAt: "2026-03-14T10:05:30" }))
        expect((await store.points.get(withSeconds.id))!.capturedAt).toBe("2026-03-14T10:05:30")
      })

      it("returns null for a missing point", async () => {
        expect(await store.points.get("pt_missing")).toBeNull()
        expect(await store.points.detail("pt_missing", STAFF)).toBeNull()
      })

      it("rejects invalid input", async () => {
        await expect(store.points.create(pointInput({ title: "  " }))).rejects.toThrow()
      })

      it("updates and bumps updatedAt", async () => {
        const p = await store.points.create(pointInput())
        await sleep(5)
        const u = await store.points.update(p.id, { title: "Renamed", tags: ["x"] })
        expect(u.title).toBe("Renamed")
        expect(u.tags).toEqual(["x"])
        expect(u.location).toEqual(p.location)
        expect(u.createdAt).toBe(p.createdAt)
        expect(u.updatedAt > p.updatedAt).toBe(true)
        expect(await store.points.get(p.id)).toEqual(u)
      })

      it("throws NotFoundError when updating a missing point", async () => {
        await expect(store.points.update("pt_missing", { title: "x" })).rejects.toBeInstanceOf(NotFoundError)
      })

      it("lists newest first", async () => {
        const a = await store.points.create(pointInput({ title: "A" }))
        await sleep(5)
        await store.points.create(pointInput({ title: "B" }))
        await sleep(5)
        await store.points.update(a.id, { title: "A2" })
        expect((await store.points.list()).map((p) => p.title)).toEqual(["A2", "B"])
      })

      it("normalizes approximate and exact locations", async () => {
        const approx = await store.points.create(pointInput({ locationPrecision: "approximate" }))
        expect(approx.locationRadiusM).toBe(100)
        expect(approx.location).toEqual([-73.99, 40.7])
        const exact = await store.points.update(approx.id, { locationPrecision: "exact", locationRadiusM: 300 })
        expect(exact.locationRadiusM).toBeNull()
      })

      it("obscures hidden locations and doesn't drift on re-save", async () => {
        const truth: [number, number] = [-73.99, 40.7]
        const p = await store.points.create(
          pointInput({ location: truth, locationPrecision: "obscured", locationRadiusM: 100 }),
        )
        expect(p.locationRadiusM).toBe(MIN_OBSCURED_RADIUS)
        expect(distance(truth, p.location)).toBeLessThanOrEqual(MIN_OBSCURED_RADIUS * 0.7 + 1)
        const again = await store.points.update(p.id, { location: p.location, title: "Edited" })
        expect(again.location).toEqual(p.location)
      })

      it("deletes a point and removes it from chapters", async () => {
        const { story, points } = await storyWithPoints(2)
        await store.points.delete(points[0].id)
        expect(await store.points.get(points[0].id)).toBeNull()
        const detail = await store.stories.getDetail(story.id, STAFF)
        expect(detail!.chapters[0].points.map((cp) => cp.pointId)).toEqual([points[1].id])
      })
    })

    /* ───────────── map list, usage, detail ───────────── */

    describe("map list and detail", () => {
      it("returns slim rows with inStory", async () => {
        const { points } = await storyWithPoints(1)
        const loose = await store.points.create(
          pointInput({
            title: "Loose",
            locationPrecision: "approximate",
            locationRadiusM: 250,
            media: [
              { id: "med_cccccccccccc", kind: "video", source: "external", url: "https://x.test/v.mp4" },
              { id: "med_dddddddddddd", kind: "image", source: "external", url: "https://x.test/a.jpg" },
              { id: "med_eeeeeeeeeeee", kind: "video", source: "external", url: "https://x.test/w.mp4" },
            ],
          }),
        )
        const rows = await store.points.mapList(STAFF)
        expect(rows).toHaveLength(2)
        const byId = Object.fromEntries(rows.map((r) => [r.id, r]))
        expect(byId[points[0].id]).toEqual({
          id: points[0].id,
          title: points[0].title,
          mediaKinds: [],
          location: points[0].location,
          locationPrecision: "exact",
          locationRadiusM: null,
          inStory: true,
        })
        expect(byId[loose.id]).toMatchObject({
          inStory: false,
          locationPrecision: "approximate",
          locationRadiusM: 250,
          mediaKinds: ["video", "image", "video"],
        })
      })

      it("reports where each point is used", async () => {
        const { collection, story, points } = await storyWithPoints(2)
        const second = await store.points.create(pointInput({ title: "Only in chapter 2" }))
        await store.stories.saveChapters(story.id, [
          { id: "ch_one000000000", title: "One", points: [{ pointId: points[0].id }] },
          {
            id: "ch_two000000000",
            title: "Two",
            points: [{ pointId: points[0].id }, { pointId: second.id }],
          },
        ])
        const detail = await store.points.detail(second.id, STAFF)
        expect(detail!.point.id).toBe(second.id)
        expect(detail!.usage).toEqual([
          {
            storyId: story.id,
            storyTitle: story.title,
            storyStatus: "draft",
            collectionId: collection.id,
            collectionTitle: collection.title,
            chapterId: "ch_two000000000",
            chapterIndex: 1,
            chapterTitle: "Two",
          },
        ])
        expect((await store.points.detail(points[0].id, STAFF))!.usage.map((u) => u.chapterIndex).sort()).toEqual([0, 1])
        expect((await store.points.detail(points[1].id, STAFF))!.usage).toEqual([])
      })
    })

    /* ───────────── visibility ───────────── */

    describe("public reads", () => {
      /** One point in a draft story and in a published one, one point only in the draft. */
      async function draftAndPublished() {
        const { collection, story: draft, points } = await storyWithPoints(2)
        const published = await store.stories.create({ collectionId: collection.id, title: "Out", status: "published" })
        await store.stories.saveChapters(published.id, [
          { id: "ch_pub000000000", title: "Published", points: [{ pointId: points[0].id }] },
        ])
        return { draft, published, shared: points[0], draftOnly: points[1] }
      }

      it("don't load draft stories", async () => {
        const { draft, published } = await draftAndPublished()
        expect(await store.stories.getDetail(draft.id, PUBLIC)).toBeNull()
        expect((await store.stories.getDetail(draft.id, STAFF))?.id).toBe(draft.id)
        expect(await store.stories.getDetail(published.id, PUBLIC)).toEqual(
          await store.stories.getDetail(published.id, STAFF),
        )
      })

      it("only list published stories where a point is used", async () => {
        const { draft, published, shared, draftOnly } = await draftAndPublished()
        const storyIds = async (id: string, opts: typeof STAFF | typeof PUBLIC) =>
          (await store.points.detail(id, opts))!.usage.map((u) => u.storyId)
        expect(await storyIds(shared.id, STAFF)).toEqual([draft.id, published.id])
        expect(await storyIds(shared.id, PUBLIC)).toEqual([published.id])
        expect(await storyIds(draftOnly.id, PUBLIC)).toEqual([])
        // The point itself is still there (all points are public until the review queue exists).
        expect((await store.points.detail(draftOnly.id, PUBLIC))?.point.id).toBe(draftOnly.id)
      })

      it("only count published stories on the map and in the list", async () => {
        const { shared, draftOnly } = await draftAndPublished()
        const inStory = async (opts: typeof STAFF | typeof PUBLIC) =>
          Object.fromEntries((await store.points.mapList(opts)).map((p) => [p.id, p.inStory]))
        expect(await inStory(STAFF)).toEqual({ [shared.id]: true, [draftOnly.id]: true })
        expect(await inStory(PUBLIC)).toEqual({ [shared.id]: true, [draftOnly.id]: false })

        const counts = async (opts: typeof STAFF | typeof PUBLIC) =>
          Object.fromEntries((await store.points.page(opts)).rows.map((p) => [p.id, p.storyCount]))
        expect(await counts(STAFF)).toEqual({ [shared.id]: 2, [draftOnly.id]: 1 })
        expect(await counts(PUBLIC)).toEqual({ [shared.id]: 1, [draftOnly.id]: 0 })
      })

      it("stop showing a story once it's unpublished", async () => {
        const { published, shared } = await draftAndPublished()
        await store.stories.update(published.id, { status: "draft" })
        expect(await store.stories.getDetail(published.id, PUBLIC)).toBeNull()
        expect((await store.points.detail(shared.id, PUBLIC))!.usage).toEqual([])
      })
    })

    /* ───────────── search ───────────── */

    describe("search", () => {
      it("matches title, description, place name and tags, case-insensitively", async () => {
        const a = await store.points.create(pointInput({ title: "Bridge crossing" }))
        const b = await store.points.create(pointInput({ title: "x", description: "On the BRIDGE" }))
        const c = await store.points.create(pointInput({ title: "y", placeName: "Brooklyn Bridge Park" }))
        const d = await store.points.create(pointInput({ title: "z", tags: ["bridges"] }))
        await store.points.create(pointInput({ title: "Unrelated" }))
        const res = await store.points.search({ q: "bridge" })
        expect(res.total).toBe(4)
        expect(new Set(res.ids)).toEqual(new Set([a.id, b.id, c.id, d.id]))
      })

      it("treats % and _ literally", async () => {
        await store.points.create(pointInput({ title: "100% sure" }))
        await store.points.create(pointInput({ title: "plain" }))
        expect((await store.points.search({ q: "%" })).total).toBe(1)
        expect((await store.points.search({ q: "_" })).total).toBe(0)
      })

      it("orders by distance from `near` and caps results", async () => {
        const far = await store.points.create(pointInput({ title: "match far", location: [-73.9, 40.8] }))
        const near = await store.points.create(pointInput({ title: "match near", location: [-73.99, 40.7] }))
        const mid = await store.points.create(pointInput({ title: "match mid", location: [-73.95, 40.75] }))
        const res = await store.points.search({ q: "match", near: [-73.99, 40.701], limit: 2, maxIds: 3 })
        expect(res.total).toBe(3)
        expect(res.ids).toEqual([near.id, mid.id, far.id])
        expect(res.top.map((p) => p.id)).toEqual([near.id, mid.id])
        expect(res.top[0]).toEqual(near)

        const capped = await store.points.search({ q: "match", maxIds: 1 })
        expect(capped.ids).toHaveLength(1)
        expect(capped.total).toBe(3)
      })

      it("matches everything for an empty query", async () => {
        await store.points.create(pointInput())
        await store.points.create(pointInput())
        expect((await store.points.search({ q: "  " })).total).toBe(2)
      })
    })

    /* ───────────── page ───────────── */

    describe("page", () => {
      it("pages most recently updated first, with the total", async () => {
        const made = []
        for (const title of ["A", "B", "C", "D", "E"]) {
          made.push(await store.points.create(pointInput({ title })))
          await sleep(5)
        }
        await store.points.update(made[1].id, { title: "B2" })
        const titles = async (page: number) =>
          (await store.points.page({ ...STAFF, page, pageSize: 2 })).rows.map((p) => p.title)
        expect(await titles(1)).toEqual(["B2", "E"])
        expect(await titles(2)).toEqual(["D", "C"])
        expect(await titles(3)).toEqual(["A"])
        expect(await store.points.page({ ...STAFF, page: 4, pageSize: 2 })).toEqual({ rows: [], total: 5 })
        const first = (await store.points.page({ ...STAFF, pageSize: 2 })).rows[0]
        expect(first).toEqual({ ...(await store.points.get(made[1].id)), storyCount: 0 })
      })

      it("filters like search", async () => {
        await store.points.create(pointInput({ title: "Bridge crossing" }))
        await store.points.create(pointInput({ title: "x", description: "On the BRIDGE" }))
        await store.points.create(pointInput({ title: "y", placeName: "Brooklyn Bridge Park" }))
        await store.points.create(pointInput({ title: "z", tags: ["bridges"] }))
        await store.points.create(pointInput({ title: "100% sure" }))
        const res = await store.points.page({ ...STAFF, q: " bridge ", pageSize: 3 })
        expect(res.total).toBe(4)
        expect(res.rows).toHaveLength(3)
        expect((await store.points.page({ ...STAFF, q: "%" })).total).toBe(1)
        expect((await store.points.page({ ...STAFF, q: "_" })).total).toBe(0)
        expect((await store.points.page({ ...STAFF, q: "  " })).total).toBe(5)
      })

      it("counts the distinct stories each point is in", async () => {
        const { collection, story, points } = await storyWithPoints(2)
        const other = await store.stories.create({ collectionId: collection.id, title: "Other" })
        await store.stories.saveChapters(story.id, [
          { id: "ch_one000000000", title: "One", points: [{ pointId: points[0].id }] },
          { id: "ch_two000000000", title: "Two", points: [{ pointId: points[0].id }] },
        ])
        await store.stories.saveChapters(other.id, [
          { id: "ch_thr000000000", title: "Three", points: [{ pointId: points[0].id }] },
        ])
        const loose = await store.points.create(pointInput({ title: "Loose" }))
        const counts = Object.fromEntries((await store.points.page(STAFF)).rows.map((r) => [r.id, r.storyCount]))
        expect(counts).toEqual({ [points[0].id]: 2, [points[1].id]: 0, [loose.id]: 0 })
      })

      it("filters by tags, needing all of them", async () => {
        const both = await store.points.create(pointInput({ title: "both", tags: ["march", "bridge"] }))
        const march = await store.points.create(pointInput({ title: "march", tags: ["march"] }))
        await store.points.create(pointInput({ title: "none" }))
        const ids = async (tags: string[]) =>
          (await store.points.page({ ...PUBLIC, tags })).rows.map((r) => r.id).sort()
        expect(await ids(["march"])).toEqual([both.id, march.id].sort())
        expect(await ids(["march", "bridge"])).toEqual([both.id])
        expect(await ids(["March"])).toEqual([]) // exact, like the tag chips
        expect(await ids(["it's"])).toEqual([])
        expect((await store.points.page({ ...PUBLIC, tags: [] })).total).toBe(3)
      })

      it("filters by the day captured, inclusive, leaving out points without a time", async () => {
        const at = async (capturedAt: string | null) => (await store.points.create(pointInput({ capturedAt }))).id
        const early = await at("2026-03-13T23:59")
        const start = await at("2026-03-14T00:00")
        const end = await at("2026-03-15T23:59:59")
        await at("2026-03-16T00:00")
        await at(null)
        const ids = async (capturedFrom?: string, capturedTo?: string) =>
          (await store.points.page({ ...PUBLIC, capturedFrom, capturedTo })).rows.map((r) => r.id).sort()
        expect(await ids("2026-03-14", "2026-03-15")).toEqual([start, end].sort())
        expect(await ids(undefined, "2026-03-14")).toEqual([early, start].sort())
        expect((await ids("2026-03-14")).length).toBe(3)
        expect((await store.points.page(PUBLIC)).total).toBe(5)
        await expect(store.points.page({ ...PUBLIC, capturedFrom: "14/03/2026" })).rejects.toThrow(/YYYY-MM-DD/)
      })

      it("filters by type: has a file of that kind, or no files for notes", async () => {
        const file = (kind: "image" | "video" | "audio" | "document", n: number) => ({
          id: `med_${kind.slice(0, 3)}${n}00000000`.slice(0, 16),
          kind,
          source: "external" as const,
          url: `https://x.test/${kind}${n}`,
        })
        const photo = await store.points.create(pointInput({ media: [file("image", 1)] }))
        const mixed = await store.points.create(pointInput({ media: [file("audio", 1), file("video", 1)] }))
        const doc = await store.points.create(pointInput({ media: [file("document", 1)] }))
        const note = await store.points.create(pointInput())
        const ids = async (type: "image" | "video" | "audio" | "document" | "note") =>
          (await store.points.page({ ...PUBLIC, type })).rows.map((r) => r.id).sort()
        expect(await ids("image")).toEqual([photo.id])
        expect(await ids("video")).toEqual([mixed.id])
        expect(await ids("audio")).toEqual([mixed.id])
        expect(await ids("document")).toEqual([doc.id])
        expect(await ids("note")).toEqual([note.id])
      })

      it("filters by a map box, also across the antimeridian", async () => {
        const nyc = await store.points.create(pointInput({ location: [-73.99, 40.7] }))
        const fiji = await store.points.create(pointInput({ location: [179.5, -17] }))
        const samoa = await store.points.create(pointInput({ location: [-172, -13.8] }))
        const ids = async (bbox: [number, number, number, number]) =>
          (await store.points.page({ ...PUBLIC, bbox })).rows.map((r) => r.id).sort()
        expect(await ids([-74.1, 40.6, -73.9, 40.8])).toEqual([nyc.id])
        expect(await ids([170, -20, -170, -10])).toEqual([fiji.id, samoa.id].sort())
        expect(await ids([0, 0, 10, 10])).toEqual([])
      })

      it("filters by story, and only by stories the audience may see", async () => {
        const { collection, story: draft, points } = await storyWithPoints(2)
        const published = await store.stories.create({ collectionId: collection.id, title: "Out", status: "published" })
        await store.stories.saveChapters(published.id, [
          { id: "ch_pub000000000", title: "A", points: [{ pointId: points[1].id }] },
          { id: "ch_pub100000000", title: "B", points: [{ pointId: points[1].id }] },
        ])
        await store.points.create(pointInput({ title: "Loose" }))
        const ids = async (storyId: string, opts: typeof STAFF | typeof PUBLIC) =>
          (await store.points.page({ ...opts, storyId })).rows.map((r) => r.id).sort()
        expect(await ids(draft.id, STAFF)).toEqual([points[0].id, points[1].id].sort())
        expect(await ids(draft.id, PUBLIC)).toEqual([])
        expect(await ids(published.id, PUBLIC)).toEqual([points[1].id]) // once, though in two chapters
        expect((await store.points.page({ ...PUBLIC, storyId: published.id })).total).toBe(1)
      })

      it("combines filters", async () => {
        await store.points.create(pointInput({ title: "Bridge", tags: ["march"], capturedAt: "2026-03-14T10:00" }))
        await store.points.create(pointInput({ title: "Bridge", tags: ["march"] }))
        await store.points.create(pointInput({ title: "Park", tags: ["march"], capturedAt: "2026-03-14T10:00" }))
        const res = await store.points.page({ ...PUBLIC, q: "bridge", tags: ["march"], capturedFrom: "2026-03-01" })
        expect(res.total).toBe(1)
      })

      it("treats bad paging input as the first page of the default size", async () => {
        await store.points.create(pointInput())
        expect((await store.points.page({ ...STAFF, page: 0, pageSize: 0 })).rows).toHaveLength(1)
        expect((await store.points.page({ ...STAFF, page: Number.NaN, pageSize: -3 })).rows).toHaveLength(1)
      })
    })

    describe("tags", () => {
      it("lists every tag in use, most used first, then A–Z", async () => {
        await store.points.create(pointInput({ tags: ["march", "bridge"] }))
        await store.points.create(pointInput({ tags: ["march", "art"] }))
        await store.points.create(pointInput())
        expect(await store.points.tags()).toEqual([
          { tag: "march", count: 2 },
          { tag: "art", count: 1 },
          { tag: "bridge", count: 1 },
        ])
      })
    })

    /* ───────────── collections ───────────── */

    describe("collections", () => {
      it("creates, gets, updates", async () => {
        const c = await store.collections.create({ title: "Spring" })
        expect(c.id).toMatch(/^col_/)
        expect(c).toMatchObject({ title: "Spring", description: "" })
        expect(await store.collections.get(c.id)).toEqual(c)
        await sleep(5)
        const u = await store.collections.update(c.id, { description: "About" })
        expect(u).toMatchObject({ title: "Spring", description: "About" })
        expect(u.updatedAt > c.updatedAt).toBe(true)
        await expect(store.collections.update("col_missing", { title: "x" })).rejects.toBeInstanceOf(NotFoundError)
        expect(await store.collections.get("col_missing")).toBeNull()
      })

      it("lists with story and distinct point counts", async () => {
        const { collection, points } = await storyWithPoints(2)
        const other = await store.stories.create({ collectionId: collection.id, title: "Second" })
        await store.stories.saveChapters(other.id, [
          { id: "ch_other0000000", title: "x", points: [{ pointId: points[0].id }] },
        ])
        await store.collections.create({ title: "Empty" })
        const list = await store.collections.list()
        const byId = Object.fromEntries(list.map((c) => [c.id, c]))
        expect(byId[collection.id]).toMatchObject({ storyCount: 2, pointCount: 2 })
        expect(list.find((c) => c.title === "Empty")).toMatchObject({ storyCount: 0, pointCount: 0 })
      })

      it("deletes stories and chapters with the collection, but not points", async () => {
        const { collection, story, points } = await storyWithPoints(1)
        await store.collections.delete(collection.id)
        expect(await store.collections.get(collection.id)).toBeNull()
        expect(await store.stories.get(story.id)).toBeNull()
        expect(await store.points.get(points[0].id)).not.toBeNull()
        expect((await store.points.mapList(STAFF))[0].inStory).toBe(false)
      })
    })

    /* ───────────── stories ───────────── */

    describe("stories", () => {
      it("needs an existing collection", async () => {
        await expect(store.stories.create({ collectionId: "col_missing", title: "x" })).rejects.toBeInstanceOf(
          NotFoundError,
        )
      })

      it("starts with one empty chapter", async () => {
        const c = await store.collections.create({ title: "C" })
        const s = await store.stories.create({ collectionId: c.id, title: "S" })
        expect(s).toMatchObject({ collectionId: c.id, title: "S", summary: "", status: "draft" })
        expect(s.id).toMatch(/^sty_/)
        const detail = await store.stories.getDetail(s.id, STAFF)
        expect(detail!.collection).toEqual(c)
        expect(detail!.chapters).toHaveLength(1)
        expect(detail!.chapters[0]).toMatchObject({
          storyId: s.id,
          position: 0,
          title: "Chapter 1",
          narrative: "",
          connection: "timeline",
          route: [],
          camera: null,
          points: [],
        })
        expect(detail!.chapters[0].id).toMatch(/^ch_/)
      })

      it("updates without moving collections", async () => {
        const { story } = await storyWithPoints(0)
        const u = await store.stories.update(story.id, { title: "New", status: "published" })
        expect(u).toMatchObject({ title: "New", status: "published", collectionId: story.collectionId })
        expect(await store.stories.get(story.id)).toEqual(u)
        await expect(store.stories.update("sty_missing", { title: "x" })).rejects.toBeInstanceOf(NotFoundError)
      })

      it("summarizes stories in a collection", async () => {
        const c = await store.collections.create({ title: "C" })
        const s = await store.stories.create({ collectionId: c.id, title: "S" })
        const p1 = await store.points.create(pointInput({ capturedAt: "2026-03-14T12:00" }))
        const p2 = await store.points.create(pointInput({ capturedAt: "2026-03-14T09:30" }))
        const p3 = await store.points.create(pointInput({ capturedAt: null }))
        await store.stories.saveChapters(s.id, [
          { id: "ch_a00000000000", title: "A", points: [{ pointId: p1.id }, { pointId: p3.id }] },
          { id: "ch_b00000000000", title: "B", points: [{ pointId: p2.id }, { pointId: p1.id }] },
        ])
        await sleep(5)
        const empty = await store.stories.create({ collectionId: c.id, title: "Empty" })
        const list = await store.stories.listByCollection(c.id)
        expect(list.map((x) => x.id)).toEqual([empty.id, s.id])
        expect(list[1]).toMatchObject({
          chapterCount: 2,
          pointCount: 3,
          startsAt: "2026-03-14T09:30",
          endsAt: "2026-03-14T12:00",
        })
        expect(list[0]).toMatchObject({ chapterCount: 1, pointCount: 0, startsAt: null, endsAt: null })
        expect(await store.stories.listByCollection("col_missing")).toEqual([])
      })

      it("lists stories by collection and title, published only for the public", async () => {
        const a = await store.collections.create({ title: "A collection" })
        const b = await store.collections.create({ title: "B collection" })
        const late = await store.stories.create({ collectionId: a.id, title: "Zebra", status: "published" })
        const early = await store.stories.create({ collectionId: b.id, title: "Apple", status: "published" })
        const draft = await store.stories.create({ collectionId: a.id, title: "Draft" })
        expect((await store.stories.list(STAFF)).map((s) => s.id)).toEqual([draft.id, late.id, early.id])
        expect(await store.stories.list(PUBLIC)).toEqual([
          { id: late.id, title: "Zebra", status: "published", collectionTitle: "A collection" },
          { id: early.id, title: "Apple", status: "published", collectionTitle: "B collection" },
        ])
      })

      it("holds and releases a story, keeping the hold through edits", async () => {
        const collection = await store.collections.create({ title: "C" })
        const story = await store.stories.create({ collectionId: collection.id, title: "S", status: "published" })
        expect(story).toMatchObject({ heldAt: null, heldReason: null })
        const held = await store.stories.setHold(story.id, "Reported")
        expect(held).toMatchObject({ heldReason: "Reported", status: "published", updatedAt: story.updatedAt })
        expect((await store.stories.update(story.id, { title: "Renamed" })).heldReason).toBe("Reported")
        expect((await store.stories.getDetail(story.id, STAFF))?.heldReason).toBe("Reported")
        expect(await store.stories.setHold(story.id, null)).toMatchObject({ heldAt: null, heldReason: null })
        await expect(store.stories.setHold("sty_missing", "x")).rejects.toThrow(NotFoundError)
      })

      it("deletes a story and its chapters", async () => {
        const { story, points } = await storyWithPoints(1)
        await store.stories.delete(story.id)
        expect(await store.stories.get(story.id)).toBeNull()
        expect(await store.stories.getDetail(story.id, STAFF)).toBeNull()
        expect((await store.points.detail(points[0].id, STAFF))!.usage).toEqual([])
        expect(await store.points.get(points[0].id)).not.toBeNull()
      })
    })

    /* ───────────── saveChapters ───────────── */

    describe("saveChapters", () => {
      it("replaces chapters in order, with points, notes, routes and cameras", async () => {
        const { story, points } = await storyWithPoints(3)
        await sleep(5)
        const drafts: ChapterDraft[] = [
          {
            id: "ch_path00000000",
            title: "March",
            narrative: "We walk",
            connection: "path",
            route: [
              [-73.99, 40.7],
              [-73.98, 40.71],
            ],
            camera: { center: [-73.99, 40.7], zoom: 15, bearing: 10, pitch: 30 },
            points: [
              { pointId: points[2].id, note: "First" },
              { pointId: points[0].id },
            ],
          },
          { id: "ch_time00000000", title: "After", points: [{ pointId: points[1].id }] },
        ]
        const detail = await store.stories.saveChapters(story.id, drafts)
        expect(detail.updatedAt > story.updatedAt).toBe(true)
        expect(detail.chapters.map((c) => [c.id, c.position, c.title])).toEqual([
          ["ch_path00000000", 0, "March"],
          ["ch_time00000000", 1, "After"],
        ])
        const march = detail.chapters[0]
        expect(march).toMatchObject({
          storyId: story.id,
          narrative: "We walk",
          connection: "path",
          route: drafts[0].route,
          camera: { center: [-73.99, 40.7], zoom: 15, bearing: 10, pitch: 30 },
        })
        expect(march.points.map((cp) => [cp.pointId, cp.position, cp.note])).toEqual([
          [points[2].id, 0, "First"],
          [points[0].id, 1, ""],
        ])
        expect(march.points[0].point).toEqual(points[2])
        expect(detail.chapters[1]).toMatchObject({ connection: "timeline", route: [], camera: null })
        expect(await store.stories.getDetail(story.id, STAFF)).toEqual(detail)
      })

      it("clears routes on timeline chapters, drops unknown and duplicate points", async () => {
        const { story, points } = await storyWithPoints(2)
        const detail = await store.stories.saveChapters(story.id, [
          {
            id: "ch_x00000000000",
            title: "X",
            connection: "timeline",
            route: [
              [0, 0],
              [1, 1],
            ],
            points: [
              { pointId: points[0].id },
              { pointId: "pt_doesnotexist" },
              { pointId: points[0].id, note: "dup" },
              { pointId: points[1].id },
            ],
          },
        ])
        expect(detail.chapters[0].route).toEqual([])
        expect(detail.chapters[0].points.map((cp) => [cp.pointId, cp.position])).toEqual([
          [points[0].id, 0],
          [points[1].id, 1],
        ])
      })

      it("can save zero chapters, and re-save the same ids", async () => {
        const { story, points } = await storyWithPoints(1)
        const first = await store.stories.saveChapters(story.id, [
          { id: "ch_keep00000000", title: "Keep", points: [{ pointId: points[0].id }] },
        ])
        const again = await store.stories.saveChapters(story.id, [
          { id: "ch_new000000000", title: "New" },
          { id: "ch_keep00000000", title: "Keep, moved", points: [{ pointId: points[0].id }] },
        ])
        expect(again.chapters.map((c) => [c.id, c.position])).toEqual([
          ["ch_new000000000", 0],
          ["ch_keep00000000", 1],
        ])
        expect(first.chapters).toHaveLength(1)
        const none = await store.stories.saveChapters(story.id, [])
        expect(none.chapters).toEqual([])
      })

      it("throws NotFoundError for a missing story", async () => {
        await expect(store.stories.saveChapters("sty_missing", [])).rejects.toBeInstanceOf(NotFoundError)
      })
    })

    /** A collection with one story whose first chapter holds `n` new points. */
    async function storyWithPoints(n: number) {
      const collection = await store.collections.create({ title: "Collection" })
      const story = await store.stories.create({ collectionId: collection.id, title: "Story" })
      const points = []
      for (let i = 0; i < n; i++) points.push(await store.points.create(pointInput({ title: `P${i}` })))
      const detail = await store.stories.getDetail(story.id, STAFF)
      await store.stories.saveChapters(story.id, [
        { id: detail!.chapters[0].id, title: "Chapter 1", points: points.map((p) => ({ pointId: p.id })) },
      ])
      return { collection, story: (await store.stories.get(story.id))!, points }
    }
  })
}
