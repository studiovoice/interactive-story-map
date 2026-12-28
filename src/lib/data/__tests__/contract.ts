/**
 * Behaviour every `DataStore` driver must have. Each driver's test file calls
 * `describeStoreContract` with a way to get a fresh, empty store.
 */
import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest"
import type { ChapterDraft, Issue, Job, PointInput, ReportInput, ReportReason, ReportTarget, SpaceType } from "@/lib/domain/schema"
import { NotFoundError, WorkflowError, type DataStore, type PointPageOptions } from "@/lib/data/repository"
import { distance } from "@/lib/geo"
import { MIN_OBSCURED_RADIUS } from "@/lib/location"

export type StoreHarness = {
  store: DataStore
  /** Remove every row. */
  reset(): Promise<void>
  /** Load a snapshot (`data/seed.json` format). */
  seed?(snapshot: import("@/lib/data/snapshot").Snapshot): Promise<void>
  /** Make sure a staff user with this id exists (stories and points refer to their authors). */
  addUser(id: string): Promise<void>
  close?(): Promise<void>
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
/** A public submission's origin: agreed terms, no account. */
const PUBLIC_ORIGIN = { source: "public", termsVersion: "test-terms" } as const
/** A media job's file id (null for other kinds). */
const mediaIdOf = (j: Job): string | null => (j.kind === "media.process" ? j.payload.mediaId : null)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Reads as a signed-in staff member (sees drafts). */
const STAFF = { audience: "staff" } as const
const SCREENER = { audience: "screener" } as const
const PUBLIC = { audience: "public" } as const

const pointInput = (overrides: Partial<PointInput> = {}): PointInput => ({
  title: "A point",
  location: [-73.99, 40.7],
  ...overrides,
})

/** A file saved in the bucket (as `saveWithStoredMedia` leaves it). */
const stored = (id: string, kind: "image" | "video" | "document" = "image") => ({
  id,
  kind,
  source: "storage" as const,
  storageKey: `points/${id}/${kind}.${kind === "image" ? "jpg" : kind === "video" ? "mp4" : "pdf"}`,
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

    /** A staff member to act as in the moves below. */
    const staffUser = async () => {
      await h.addUser("usr_staff")
      return "usr_staff"
    }

    /** Submit and approve a draft, as the app does. */
    const publish = async (storyId: string) => {
      const by = await staffUser()
      await store.stories.submit(storyId, by)
      return store.stories.review(storyId, { approve: true, by, note: null })
    }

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
        const p = await store.points.create(pointInput(), PUBLIC_ORIGIN)
        expect(p).toMatchObject({ source: "public", createdBy: null, termsVersion: "test-terms" })
        const updated = await store.points.update(p.id, { title: "Renamed" })
        expect(updated).toMatchObject({ title: "Renamed", source: "public", createdBy: null })
        // An update can't change the origin, even if it's smuggled into the input.
        const sneaky = await store.points.update(p.id, { title: "Again", source: "staff" } as never)
        expect(sneaky.source).toBe("public")
      })

      it("starts public submissions as submitted and staff points as accepted", async () => {
        const pub = await store.points.create(pointInput(), PUBLIC_ORIGIN)
        const staff = await store.points.create(pointInput(), { source: "staff", createdBy: null })
        expect(pub.status).toBe("submitted")
        expect(staff.status).toBe("accepted")
      })

      it("changes status only through setStatus, without bumping updatedAt", async () => {
        const p = await store.points.create(pointInput(), PUBLIC_ORIGIN)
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
            media: [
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
        expect(got!.media).toHaveLength(1)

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

      it("moves hidden points by the shift it's given, so they land together", async () => {
        const input = pointInput({ location: [-73.99, 40.7], locationPrecision: "obscured", locationRadiusM: 500 })
        const options = { shift: { distance: 0.25, bearing: 0.25 } }
        const a = await store.points.create(input, undefined, options)
        const b = await store.points.create(input, undefined, options)
        expect(b.location).toEqual(a.location)
        expect(distance([-73.99, 40.7], a.location)).toBeCloseTo(175, -1)

        // An exact point hidden later lands there too, and stays put when saved again.
        const c = await store.points.create(pointInput({ location: [-73.99, 40.7] }))
        const hide = { locationPrecision: "obscured", locationRadiusM: 500 } as const
        const hidden = await store.points.update(c.id, hide, options)
        expect(hidden.location).toEqual(a.location)
        const again = await store.points.update(c.id, { location: hidden.location, ...hide }, options)
        expect(again.location).toEqual(a.location)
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
      it("returns slim rows", async () => {
        const { points } = await storyWithPoints(1)
        const loose = await store.points.create(
          pointInput({
            title: "Loose",
            locationPrecision: "approximate",
            locationRadiusM: 250,
            media: [{ id: "med_cccccccccccc", kind: "video", source: "external", url: "https://x.test/v.mp4" }],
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
          isPublic: false, // its story is a draft
        })
        expect(byId[loose.id]).toMatchObject({
          isPublic: false,
          locationPrecision: "approximate",
          locationRadiusM: 250,
          mediaKinds: ["video"],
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
      /**
       * Every case of the rule (only accepted, unheld points in a published, unheld story are public):
       * - `shared`: in the draft and the published story → public
       * - `draftOnly`: only in the draft → hidden
       * - `loose`: in no story → hidden
       * - `rejected`, `held`, `submitted`: in the published story, but not usable → hidden
       * - `inHeldStory`: only in a published story that's held → hidden
       */
      async function world() {
        const { collection, story: draft, points } = await storyWithPoints(2)
        const [shared, draftOnly] = points
        const make = async (title: string, tags: string[] = []) => store.points.create(pointInput({ title, tags }))
        const loose = await make("Loose", ["loose-tag"])
        const rejected = await make("Rejected", ["rejected-tag"])
        const held = await make("Held", ["held-tag"])
        const submitted = await store.points.create(pointInput({ title: "Submitted" }), PUBLIC_ORIGIN)
        const inHeldStory = await make("In held story", ["held-story-tag"])
        await store.points.update(shared.id, { tags: ["public-tag"] })
        await store.points.setStatus(rejected.id, "rejected")
        await store.points.setHold(held.id, "Reported")

        const published = await store.stories.create({ collectionId: collection.id, title: "Out" }, { status: "published" })
        await store.stories.saveChapters(published.id, [
          {
            id: "ch_pub000000000",
            title: "Published",
            points: [shared, rejected, held, submitted].map((p) => ({ pointId: p.id })),
          },
        ])
        const heldStory = await store.stories.create({ collectionId: collection.id, title: "Held" }, { status: "published" })
        await store.stories.saveChapters(heldStory.id, [
          { id: "ch_held00000000", title: "Held", points: [{ pointId: inHeldStory.id }] },
        ])
        await store.stories.setHold(heldStory.id, "Reported")
        const all = { shared, draftOnly, loose, rejected, held, submitted, inHeldStory }
        return { draft, published, heldStory, ...all, allIds: Object.values(all).map((p) => p.id).sort() }
      }
      type Opts = typeof STAFF | typeof PUBLIC | typeof SCREENER
      const sorted = (ids: string[]) => [...ids].sort()

      it("only show accepted, unheld points in a published, unheld story", async () => {
        const w = await world()
        const reads: Record<string, (o: Opts) => Promise<string[]>> = {
          mapList: async (o) => (await store.points.mapList(o)).map((p) => p.id),
          page: async (o) => (await store.points.page(o)).rows.map((p) => p.id),
          search: async (o) => (await store.points.search({ ...o, q: "" })).ids,
        }
        // Curators don't see unscreened or rejected submissions; screeners see everything, but
        // rejected ones aren't listed unless asked for.
        const screened = w.allIds.filter((id) => id !== w.rejected.id && id !== w.submitted.id)
        for (const [name, read] of Object.entries(reads)) {
          expect(sorted(await read(PUBLIC)), name).toEqual([w.shared.id])
          expect(sorted(await read(STAFF)), name).toEqual(screened)
          expect(sorted(await read(SCREENER)), name).toEqual(w.allIds.filter((id) => id !== w.rejected.id))
        }
        const rejected = { ...SCREENER, status: "rejected" } as const
        expect((await store.points.page(rejected)).rows.map((p) => p.id)).toEqual([w.rejected.id])
        expect((await store.points.mapList(rejected)).map((p) => p.id)).toEqual([w.rejected.id])
        // Opened by its link (from the rejected list), it's on the map for screeners only.
        const linked = async (o: Opts) => (await store.points.mapList({ ...o, linkedId: w.rejected.id })).map((p) => p.id)
        expect(sorted(await linked(SCREENER))).toEqual(w.allIds)
        expect(sorted(await linked(STAFF))).toEqual(screened)
        expect(await linked(PUBLIC)).toEqual([w.shared.id])
        // It doesn't narrow the rest, or get past a status.
        const submitted = { ...SCREENER, status: "submitted", linkedId: w.rejected.id } as const
        expect((await store.points.mapList(submitted)).map((p) => p.id)).toEqual([w.submitted.id])
        expect((await store.points.page(PUBLIC)).total).toBe(1)
        expect((await store.points.search({ ...PUBLIC, q: "" })).total).toBe(1)
        for (const p of [w.draftOnly, w.loose, w.rejected, w.held, w.submitted, w.inHeldStory]) {
          expect(await store.points.detail(p.id, PUBLIC), p.title).toBeNull()
          expect((await store.points.detail(p.id, SCREENER))?.point.id, p.title).toBe(p.id)
        }
        for (const p of [w.rejected, w.submitted]) expect(await store.points.detail(p.id, STAFF), p.title).toBeNull()
        expect((await store.points.detail(w.shared.id, PUBLIC))?.point.id).toBe(w.shared.id)
      })

      it("only list tags of public points", async () => {
        await world()
        expect((await store.points.tags(PUBLIC)).map((t) => t.tag)).toEqual(["public-tag"])
        expect((await store.points.tags(STAFF)).map((t) => t.tag)).toEqual(
          ["held-story-tag", "held-tag", "loose-tag", "public-tag"],
        )
        expect((await store.points.tags(SCREENER)).map((t) => t.tag)).not.toContain("rejected-tag")
      })

      it("only load published, unheld stories, and play only their usable points", async () => {
        const w = await world()
        expect(await store.stories.getDetail(w.draft.id, PUBLIC)).toBeNull()
        expect(await store.stories.getDetail(w.heldStory.id, PUBLIC)).toBeNull()
        const pointIds = async (o: Opts) =>
          (await store.stories.getDetail(w.published.id, o))!.chapters.flatMap((c) => c.points.map((p) => p.pointId))
        expect(await pointIds(PUBLIC)).toEqual([w.shared.id])
        expect(await pointIds(STAFF)).toEqual([w.shared.id, w.rejected.id, w.held.id, w.submitted.id])
        expect((await store.stories.list(PUBLIC)).map((s) => s.id)).toEqual([w.published.id])
        expect((await store.stories.list(STAFF)).map((s) => s.id).sort()).toEqual(
          sorted([w.draft.id, w.published.id, w.heldStory.id]),
        )
      })

      it("only list and count visible stories where a point is used", async () => {
        const w = await world()
        const storyIds = async (id: string, o: Opts) => (await store.points.detail(id, o))!.usage.map((u) => u.storyId)
        expect(await storyIds(w.shared.id, STAFF)).toEqual([w.draft.id, w.published.id])
        expect(await storyIds(w.shared.id, PUBLIC)).toEqual([w.published.id])
        expect((await store.points.page(PUBLIC)).rows[0].storyCount).toBe(1)
        expect((await store.points.mapList(PUBLIC))[0].isPublic).toBe(true)
        const staffCounts = Object.fromEntries((await store.points.page(STAFF)).rows.map((p) => [p.id, p.storyCount]))
        expect(staffCounts).toMatchObject({ [w.shared.id]: 2, [w.draftOnly.id]: 1, [w.loose.id]: 0, [w.inHeldStory.id]: 1 })
      })

      it("tell staff which points the public can see", async () => {
        const w = await world()
        // Not the ones in a draft or held story, held themselves, or not accepted.
        for (const rows of [await store.points.mapList(SCREENER), (await store.points.page(SCREENER)).rows]) {
          expect(rows).toHaveLength(w.allIds.length - 1) // not the rejected one
          expect(rows.filter((p) => p.isPublic).map((p) => p.id)).toEqual([w.shared.id])
        }
        expect((await store.points.page(PUBLIC)).rows.map((p) => p.isPublic)).toEqual([true])
      })

      it("follow publishing, holds and status changes", async () => {
        const w = await world()
        const publicIds = async () => sorted((await store.points.mapList(PUBLIC)).map((p) => p.id))

        // Releasing the held story and the held point makes them public again.
        await store.stories.setHold(w.heldStory.id, null)
        await store.points.setHold(w.held.id, null)
        expect(await publicIds()).toEqual(sorted([w.shared.id, w.held.id, w.inHeldStory.id]))

        // Accepting the submitted point publishes it, since it's already in a published story.
        await store.points.setStatus(w.submitted.id, "accepted")
        expect(await publicIds()).toContain(w.submitted.id)

        // Unpublishing a story hides its points unless another published story has them.
        await store.stories.withdraw(w.published.id, await staffUser())
        expect(await publicIds()).toEqual([w.inHeldStory.id])
        expect(await store.stories.getDetail(w.published.id, PUBLIC)).toBeNull()
        expect(await store.points.detail(w.shared.id, PUBLIC)).toBeNull()

        // Publishing the draft brings back the shared point.
        await publish(w.draft.id)
        expect(await publicIds()).toEqual(sorted([w.shared.id, w.draftOnly.id, w.inHeldStory.id]))
      })

      it("only find a file's point when the audience may see it", async () => {
        const file = (id: string) => ({ id, kind: "image" as const, source: "storage" as const, storageKey: `points/${id}/image.jpg` })
        const { story } = await storyWithPoints(0)
        const inStory = await store.points.create(pointInput({ media: [file("med_aaaaaaaaaaaa")] }))
        const loose = await store.points.create(pointInput({ media: [file("med_cccccccccccc")] }))
        await store.stories.saveChapters(story.id, [
          { id: "ch_one000000000", title: "One", points: [{ pointId: inStory.id }] },
        ])
        // A draft story: nothing is public yet.
        expect(await store.points.mediaOwner("med_aaaaaaaaaaaa", PUBLIC)).toBeNull()
        expect(await store.points.mediaOwner("med_aaaaaaaaaaaa", STAFF)).toBe(inStory.id)

        await publish(story.id)
        // Published, but the public only gets files once their hidden data is removed.
        expect(await store.points.mediaOwner("med_aaaaaaaaaaaa", PUBLIC)).toBeNull()
        await store.points.mediaProcessed(inStory.id, "med_aaaaaaaaaaaa", {
          storageKey: "points/med_aaaaaaaaaaaa/image.jpg",
          thumbnailKey: null,
        })
        expect(await store.points.mediaOwner("med_aaaaaaaaaaaa", PUBLIC)).toBe(inStory.id)
        expect(await store.points.mediaOwner("med_cccccccccccc", PUBLIC)).toBeNull()
        expect(await store.points.mediaOwner("med_cccccccccccc", STAFF)).toBe(loose.id)
        expect(await store.points.mediaOwner("med_dddddddddddd", STAFF)).toBeNull()

        await store.points.setHold(inStory.id, "Reported")
        expect(await store.points.mediaOwner("med_aaaaaaaaaaaa", PUBLIC)).toBeNull()
      })

      it("keep the story filter to visible stories", async () => {
        const w = await world()
        const ids = async (storyId: string, o: Opts) => (await store.points.page({ ...o, storyId })).rows.map((r) => r.id)
        expect(await ids(w.published.id, PUBLIC)).toEqual([w.shared.id])
        expect(await ids(w.heldStory.id, PUBLIC)).toEqual([])
        expect(await ids(w.heldStory.id, STAFF)).toEqual([w.inHeldStory.id])
      })
    })

    /* ───────────── search ───────────── */

    describe("guestbook entries", () => {
      it("are only listed in the pool, not on maps, in searches, tags or the public list", async () => {
        const entry = await store.points.create(
          pointInput({ title: "Ana", tags: ["visit"] }),
          { ...PUBLIC_ORIGIN, guestbook: "gould-gallery" },
        )
        expect(entry).toMatchObject({ guestbook: "gould-gallery", status: "submitted" })
        const other = await store.points.create(pointInput({ title: "March" }))
        expect(other.guestbook).toBeNull()
        await store.points.setStatus(entry.id, "accepted")
        const c = await store.collections.create({ title: "C" })
        const s = await store.stories.create({ collectionId: c.id, title: "S" })
        const { chapters } = (await store.stories.getDetail(s.id, STAFF))!
        await store.stories.saveChapters(s.id, [
          { id: chapters[0].id, title: "1", points: [{ pointId: entry.id }, { pointId: other.id }] },
        ])
        await publish(s.id)

        for (const audience of [PUBLIC, STAFF, SCREENER]) {
          expect((await store.points.mapList(audience)).map((p) => p.id)).toEqual([other.id])
          expect((await store.points.search({ q: "", ...audience })).ids).toEqual([other.id])
          expect(await store.points.tags(audience)).toEqual([])
        }
        // Staff can still open one by its link.
        const linked = await store.points.mapList({ ...STAFF, linkedId: entry.id })
        expect(linked.map((p) => p.id).sort()).toEqual([entry.id, other.id].sort())

        const page = async (opts: PointPageOptions) => (await store.points.page(opts)).rows.map((p) => p.id)
        expect(await page({ ...PUBLIC, guestbook: false })).toEqual([other.id])
        expect(await page({ ...STAFF, guestbook: true })).toEqual([entry.id])
        expect(await page(STAFF)).toHaveLength(2)
        // They don't need labels.
        expect(await page({ ...STAFF, missing: "any" })).toEqual([other.id])

        // The public sees it in the story.
        const played = await store.stories.getDetail(s.id, PUBLIC)
        expect(played!.chapters[0].points.map((p) => p.pointId)).toEqual([entry.id, other.id])
      })
    })

    describe("search", () => {
      it("matches title, description, place name and tags, case-insensitively", async () => {
        const a = await store.points.create(pointInput({ title: "Bridge crossing" }))
        const b = await store.points.create(pointInput({ title: "x", description: "On the BRIDGE" }))
        const c = await store.points.create(pointInput({ title: "y", placeName: "Brooklyn Bridge Park" }))
        const d = await store.points.create(pointInput({ title: "z", tags: ["bridges"] }))
        await store.points.create(pointInput({ title: "Unrelated" }))
        const res = await store.points.search({ ...STAFF, q: "bridge" })
        expect(res.total).toBe(4)
        expect(new Set(res.ids)).toEqual(new Set([a.id, b.id, c.id, d.id]))
      })

      it("treats % and _ literally", async () => {
        await store.points.create(pointInput({ title: "100% sure" }))
        await store.points.create(pointInput({ title: "plain" }))
        expect((await store.points.search({ ...STAFF, q: "%" })).total).toBe(1)
        expect((await store.points.search({ ...STAFF, q: "_" })).total).toBe(0)
      })

      it("orders by distance from `near` and caps results", async () => {
        const far = await store.points.create(pointInput({ title: "match far", location: [-73.9, 40.8] }))
        const near = await store.points.create(pointInput({ title: "match near", location: [-73.99, 40.7] }))
        const mid = await store.points.create(pointInput({ title: "match mid", location: [-73.95, 40.75] }))
        const res = await store.points.search({ ...STAFF, q: "match", near: [-73.99, 40.701], limit: 2, maxIds: 3 })
        expect(res.total).toBe(3)
        expect(res.ids).toEqual([near.id, mid.id, far.id])
        expect(res.top.map((p) => p.id)).toEqual([near.id, mid.id])
        expect(res.top[0]).toEqual(near)

        const capped = await store.points.search({ ...STAFF, q: "match", maxIds: 1 })
        expect(capped.ids).toHaveLength(1)
        expect(capped.total).toBe(3)
      })

      it("matches everything for an empty query", async () => {
        await store.points.create(pointInput())
        await store.points.create(pointInput())
        expect((await store.points.search({ ...STAFF, q: "  " })).total).toBe(2)
      })
    })

    /* ───────────── page ───────────── */

    describe("page", () => {
      it("filters the pool: status, issue, space type, story use and missing labels", async () => {
        await store.vocab.upsert({
          issues: ["racism", "housing"].map((id, position) => ({
            id,
            label: id,
            lcshHeading: null,
            lcshUri: null,
            description: "",
            position,
          })),
          spaceTypes: ["bridges", "streets"].map((id, position) => ({
            id,
            term: id,
            label: id,
            group: "Streets",
            access: "",
            definition: "",
            useNote: "",
            helpText: "",
            source: "Getty AAT",
            sourceId: null,
            uri: null,
            position,
          })),
        })
        const file = (n: string, spaceTypeId?: string) => ({
          id: `med_${n.padEnd(12, "0")}`,
          kind: "image" as const,
          url: `https://example.org/${n}.jpg`,
          ...(spaceTypeId ? { spaceTypeId } : {}),
        })
        const done = await store.points.create(
          pointInput({ title: "Done", issueIds: ["racism"], capturedAt: "2026-03-14T10:00", media: [file("a", "bridges")] }),
        )
        const noIssue = await store.points.create(
          pointInput({ title: "No issue", capturedAt: "2026-03-14T10:00", media: [file("b", "streets")] }),
        )
        await store.points.create(pointInput({ title: "No time", issueIds: ["housing"] }))
        await store.points.create(
          pointInput({
            title: "Half",
            issueIds: ["racism", "housing"],
            capturedAt: "2026-03-14T10:00",
            media: [file("d")],
          }),
        )
        const rejected = await store.points.create(pointInput({ title: "Rejected" }))
        await store.points.setStatus(rejected.id, "rejected")
        const c = await store.collections.create({ title: "C" })
        const draft = await store.stories.create({ collectionId: c.id, title: "Draft" })
        const live = await store.stories.create({ collectionId: c.id, title: "Live" }, { status: "published" })
        await store.stories.saveChapters(draft.id, [{ id: "ch_draft0000000", title: "D", points: [{ pointId: done.id }] }])
        await store.stories.saveChapters(live.id, [{ id: "ch_live00000000", title: "L", points: [{ pointId: noIssue.id }] }])

        const titles = async (opts: Partial<PointPageOptions>) =>
          (await store.points.page({ ...STAFF, status: "accepted", ...opts })).rows.map((p) => p.title).sort()
        expect(await titles({})).toEqual(["Done", "Half", "No issue", "No time"])
        expect(await titles({ status: "rejected" })).toEqual([]) // curators never see rejected points
        expect(await titles({ ...SCREENER, status: "rejected" })).toEqual(["Rejected"])
        expect(await titles({ issueId: "racism" })).toEqual(["Done", "Half"])
        expect(await titles({ spaceTypeId: "bridges" })).toEqual(["Done"])
        expect(await titles({ usage: "unused" })).toEqual(["Half", "No time"])
        expect(await titles({ usage: "in-draft" })).toEqual(["Done"])
        expect(await titles({ missing: "issues" })).toEqual(["No issue"])
        expect(await titles({ missing: "time" })).toEqual(["No time"])
        expect(await titles({ missing: "space-type" })).toEqual(["Half"])
        expect(await titles({ missing: "any" })).toEqual(["Half", "No issue", "No time"])
        expect((await store.points.page({ ...STAFF, status: "accepted", missing: "any", issueId: "housing" })).total).toBe(2)
      })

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
        expect(first).toEqual({ ...(await store.points.get(made[1].id)), storyCount: 0, isPublic: false })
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
          (await store.points.page({ ...STAFF, tags })).rows.map((r) => r.id).sort()
        expect(await ids(["march"])).toEqual([both.id, march.id].sort())
        expect(await ids(["march", "bridge"])).toEqual([both.id])
        expect(await ids(["March"])).toEqual([]) // exact, like the tag chips
        expect(await ids(["it's"])).toEqual([])
        expect((await store.points.page({ ...STAFF, tags: [] })).total).toBe(3)
      })

      it("filters by the day captured, inclusive, leaving out points without a time", async () => {
        const at = async (capturedAt: string | null) => (await store.points.create(pointInput({ capturedAt }))).id
        const early = await at("2026-03-13T23:59")
        const start = await at("2026-03-14T00:00")
        const end = await at("2026-03-15T23:59:59")
        await at("2026-03-16T00:00")
        await at(null)
        const ids = async (capturedFrom?: string, capturedTo?: string) =>
          (await store.points.page({ ...STAFF, capturedFrom, capturedTo })).rows.map((r) => r.id).sort()
        expect(await ids("2026-03-14", "2026-03-15")).toEqual([start, end].sort())
        expect(await ids(undefined, "2026-03-14")).toEqual([early, start].sort())
        expect((await ids("2026-03-14")).length).toBe(3)
        expect((await store.points.page(STAFF)).total).toBe(5)
        await expect(store.points.page({ ...STAFF, capturedFrom: "14/03/2026" })).rejects.toThrow(/YYYY-MM-DD/)
      })

      it("filters by type: the kind of its file, or no file for notes", async () => {
        const file = (kind: "image" | "video" | "audio" | "document", n: number) => ({
          id: `med_${kind.slice(0, 3)}${n}00000000`.slice(0, 16),
          kind,
          source: "external" as const,
          url: `https://x.test/${kind}${n}`,
        })
        const photo = await store.points.create(pointInput({ media: [file("image", 1)] }))
        const clip = await store.points.create(pointInput({ media: [file("audio", 1)] }))
        const video = await store.points.create(pointInput({ media: [file("video", 1)] }))
        const doc = await store.points.create(pointInput({ media: [file("document", 1)] }))
        const note = await store.points.create(pointInput())
        const ids = async (type: "image" | "video" | "audio" | "document" | "note") =>
          (await store.points.page({ ...STAFF, type })).rows.map((r) => r.id).sort()
        expect(await ids("image")).toEqual([photo.id])
        expect(await ids("video")).toEqual([video.id])
        expect(await ids("audio")).toEqual([clip.id])
        expect(await ids("document")).toEqual([doc.id])
        expect(await ids("note")).toEqual([note.id])
      })

      it("filters by a map box, also across the antimeridian", async () => {
        const nyc = await store.points.create(pointInput({ location: [-73.99, 40.7] }))
        const fiji = await store.points.create(pointInput({ location: [179.5, -17] }))
        const samoa = await store.points.create(pointInput({ location: [-172, -13.8] }))
        const ids = async (bbox: [number, number, number, number]) =>
          (await store.points.page({ ...STAFF, bbox })).rows.map((r) => r.id).sort()
        expect(await ids([-74.1, 40.6, -73.9, 40.8])).toEqual([nyc.id])
        expect(await ids([170, -20, -170, -10])).toEqual([fiji.id, samoa.id].sort())
        expect(await ids([0, 0, 10, 10])).toEqual([])
      })

      it("filters by story, and only by stories the audience may see", async () => {
        const { collection, story: draft, points } = await storyWithPoints(2)
        const published = await store.stories.create({ collectionId: collection.id, title: "Out" }, { status: "published" })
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
        const res = await store.points.page({ ...STAFF, q: "bridge", tags: ["march"], capturedFrom: "2026-03-01" })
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
        expect(await store.points.tags(STAFF)).toEqual([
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
        expect((await store.points.page(STAFF)).rows[0].storyCount).toBe(0)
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
        const u = await store.stories.update(story.id, { title: "New", summary: "Changed" })
        expect(u).toMatchObject({ title: "New", summary: "Changed", status: "draft", collectionId: story.collectionId })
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
        const late = await store.stories.create({ collectionId: a.id, title: "Zebra" }, { status: "published" })
        const early = await store.stories.create({ collectionId: b.id, title: "Apple" }, { status: "published" })
        const draft = await store.stories.create({ collectionId: a.id, title: "Draft" })
        expect((await store.stories.list(STAFF)).map((s) => s.id)).toEqual([draft.id, late.id, early.id])
        expect(await store.stories.list(PUBLIC)).toEqual([
          { id: late.id, title: "Zebra", status: "published", collectionTitle: "A collection" },
          { id: early.id, title: "Apple", status: "published", collectionTitle: "B collection" },
        ])
      })

      it("lists published stories, latest first, from what the public can see", async () => {
        const c = await store.collections.create({ title: "C" })
        const story = async (title: string, points: PointInput[]) => {
          const s = await store.stories.create({ collectionId: c.id, title, summary: `About ${title}` })
          const made = []
          for (const p of points) made.push(await store.points.create(p))
          await store.stories.saveChapters(s.id, [
            { id: `ch_${s.id.slice(4)}`, title: "A", points: made.map((p) => ({ pointId: p.id })) },
          ])
          return { ...s, points: made }
        }
        const first = await story("First", [
          pointInput({ title: "Note", capturedAt: "2026-03-14T12:00" }),
          pointInput({ title: "Video", capturedAt: "2026-03-15T09:00", media: [stored("med_video", "video")] }),
          pointInput({ title: "Photo", capturedAt: "2026-03-14T09:30", media: [stored("med_photo")] }),
          pointInput({ title: "Held", capturedAt: "2020-01-01T00:00", media: [stored("med_held")] }),
        ])
        await store.points.setHold(first.points[3].id, "Reported")
        const second = await story("Second", [pointInput({ title: "Only a note" })])
        const empty = await story("Empty", [])
        const held = await story("Held story", [pointInput()])
        await story("Draft", [pointInput()])
        for (const s of [second, empty, held, first]) {
          await publish(s.id)
          await sleep(5)
        }
        await store.stories.setHold(held.id, "Reported")

        const published = await store.stories.published()
        expect(published.map((s) => s.id)).toEqual([first.id, second.id])
        expect(published[0]).toMatchObject({
          title: "First",
          summary: "About First",
          collectionId: c.id,
          collectionTitle: "C",
          startsAt: "2026-03-14T09:30",
          endsAt: "2026-03-15T09:00",
          cover: { title: "Photo" },
        })
        expect(published[1]).toMatchObject({ startsAt: null, cover: { title: "Only a note" } })
        expect((await store.stories.published({ limit: 1 })).map((s) => s.id)).toEqual([first.id])
      })

      it("puts the admins' picks first, then the latest stories", async () => {
        const c = await store.collections.create({ title: "C" })
        const ids: string[] = []
        for (const title of ["Oldest", "Middle", "Newest"]) {
          const s = await store.stories.create({ collectionId: c.id, title })
          const point = await store.points.create(pointInput())
          await store.stories.saveChapters(s.id, [
            { id: `ch_${s.id.slice(4)}`, title: "A", points: [{ pointId: point.id }] },
          ])
          await publish(s.id)
          await sleep(5)
          ids.push(s.id)
        }
        const [oldest, middle, newest] = ids
        const home = async (limit = 10) =>
          (await store.stories.published({ limit, featuredFirst: true })).map((s) => s.id)

        expect(await store.stories.featured()).toEqual([])
        expect(await home()).toEqual([newest, middle, oldest])

        await store.stories.setFeatured([oldest, middle])
        expect(await home()).toEqual([oldest, middle, newest])
        expect(await home(1)).toEqual([oldest])
        // Only where asked for: the stories page stays latest first.
        expect((await store.stories.published()).map((s) => s.id)).toEqual([newest, middle, oldest])

        // A new list replaces the old one, order included.
        await store.stories.setFeatured([middle, oldest])
        expect(await home()).toEqual([middle, oldest, newest])

        // Taken down: skipped on the home page, but still picked for when it's back.
        await store.stories.setHold(middle, "Reported")
        expect(await home()).toEqual([oldest, newest])
        expect(await store.stories.featured()).toEqual([
          { id: middle, title: "Middle", status: "published", collectionTitle: "C" },
          { id: oldest, title: "Oldest", status: "published", collectionTitle: "C" },
        ])

        await expect(store.stories.setFeatured([newest, "sty_missing"])).rejects.toThrow(NotFoundError)
        expect((await store.stories.featured()).map((s) => s.id)).toEqual([middle, oldest])

        await store.stories.delete(middle)
        expect((await store.stories.featured()).map((s) => s.id)).toEqual([oldest])
        await store.stories.setFeatured([])
        expect(await store.stories.featured()).toEqual([])
      })

      it("holds and releases a story, keeping the hold through edits", async () => {
        const collection = await store.collections.create({ title: "C" })
        const story = await store.stories.create({ collectionId: collection.id, title: "S" }, { status: "published" })
        expect(story).toMatchObject({ heldAt: null, heldReason: null })
        const held = await store.stories.setHold(story.id, "Reported")
        expect(held).toMatchObject({ heldReason: "Reported", status: "published", updatedAt: story.updatedAt })
        expect((await store.stories.update(story.id, { title: "Renamed" })).heldReason).toBe("Reported")
        expect((await store.stories.getDetail(story.id, STAFF))?.heldReason).toBe("Reported")
        expect(await store.stories.setHold(story.id, null)).toMatchObject({ heldAt: null, heldReason: null })
        await expect(store.stories.setHold("sty_missing", "x")).rejects.toThrow(NotFoundError)
      })

      it("records who started a story", async () => {
        await h.addUser("usr_cora")
        const c = await store.collections.create({ title: "C" })
        const s = await store.stories.create({ collectionId: c.id, title: "S" }, { createdBy: "usr_cora" })
        expect(s).toMatchObject({
          createdBy: "usr_cora",
          submittedAt: null,
          submittedBy: null,
          reviewedAt: null,
          reviewedBy: null,
          reviewNote: null,
        })
        expect((await store.stories.create({ collectionId: c.id, title: "Imported" })).createdBy).toBeNull()
      })

      it("goes draft → in review → published, and back to draft with a note", async () => {
        await h.addUser("usr_cora")
        await h.addUser("usr_ada")
        const c = await store.collections.create({ title: "C" })
        const s = await store.stories.create({ collectionId: c.id, title: "S" }, { createdBy: "usr_cora" })

        const submitted = await store.stories.submit(s.id, "usr_cora")
        expect(submitted).toMatchObject({ status: "in_review", submittedBy: "usr_cora" })
        expect(submitted.submittedAt).toMatch(ISO)
        expect(await store.stories.getDetail(s.id, PUBLIC)).toBeNull()

        const sentBack = await store.stories.review(s.id, { approve: false, by: "usr_ada", note: "  Add dates  " })
        expect(sentBack).toMatchObject({ status: "draft", reviewedBy: "usr_ada", reviewNote: "Add dates" })
        expect(sentBack.reviewedAt).toMatch(ISO)

        // Resubmitting clears the old review; the submission is the new one.
        const again = await store.stories.submit(s.id, "usr_cora")
        expect(again).toMatchObject({ status: "in_review", reviewedAt: null, reviewedBy: null, reviewNote: null })

        const published = await store.stories.review(s.id, { approve: true, by: "usr_ada", note: "" })
        expect(published).toMatchObject({ status: "published", reviewedBy: "usr_ada", reviewNote: null })
        expect(await store.stories.getDetail(s.id, PUBLIC)).not.toBeNull()
        expect(await store.stories.get(s.id)).toEqual(published)
      })

      it("publishes a draft directly, counting it as submitted and reviewed", async () => {
        await h.addUser("usr_ada")
        const c = await store.collections.create({ title: "C" })
        const s = await store.stories.create({ collectionId: c.id, title: "S" }, { createdBy: "usr_ada" })
        const published = await store.stories.publish(s.id, "usr_ada")
        expect(published).toMatchObject({ status: "published", submittedBy: "usr_ada", reviewedBy: "usr_ada", reviewNote: null })
        expect(published.reviewedAt).toBe(published.submittedAt)
        expect(await store.stories.getDetail(s.id, PUBLIC)).not.toBeNull()
        expect((await store.audit.forEntity("story", s.id)).map((e) => e.action)).toEqual(["story.publish"])

        await store.stories.withdraw(s.id, "usr_ada")
        await store.stories.submit(s.id, "usr_ada")
        await expect(store.stories.publish(s.id, "usr_ada")).rejects.toBeInstanceOf(WorkflowError) // in review: review it
      })

      it("withdraws an in-review or published story to draft", async () => {
        await h.addUser("usr_cora")
        const c = await store.collections.create({ title: "C" })
        const inReview = await store.stories.submit((await store.stories.create({ collectionId: c.id, title: "A" })).id, "usr_cora")
        expect(await store.stories.withdraw(inReview.id, "usr_cora")).toMatchObject({ status: "draft", submittedBy: "usr_cora" })
        const live = await store.stories.create({ collectionId: c.id, title: "B" }, { status: "published" })
        const withdrawn = await store.stories.withdraw(live.id, "usr_cora")
        expect(withdrawn.status).toBe("draft")
        expect(withdrawn.updatedAt >= live.updatedAt).toBe(true)
        expect(await store.stories.getDetail(live.id, PUBLIC)).toBeNull()
      })

      it("refuses moves from the wrong status, changing nothing", async () => {
        await h.addUser("usr_ada")
        const c = await store.collections.create({ title: "C" })
        const draft = await store.stories.create({ collectionId: c.id, title: "Draft" })
        const live = await store.stories.create({ collectionId: c.id, title: "Live" }, { status: "published" })
        const refused = [
          store.stories.review(draft.id, { approve: true, by: "usr_ada", note: null }),
          store.stories.withdraw(draft.id, "usr_ada"),
          store.stories.submit(live.id, "usr_ada"),
          store.stories.review(live.id, { approve: false, by: "usr_ada", note: "x" }),
        ]
        for (const attempt of refused) await expect(attempt).rejects.toBeInstanceOf(WorkflowError)
        expect(await store.stories.get(draft.id)).toEqual(draft)
        expect(await store.stories.get(live.id)).toEqual(live)
        expect(await store.audit.forEntity("story", draft.id)).toEqual([])
        expect(await store.audit.forEntity("story", live.id)).toEqual([])
        await expect(store.stories.submit("sty_missing", "usr_ada")).rejects.toBeInstanceOf(NotFoundError)
      })

      it("lets only one of two reviewers act on a submission", async () => {
        await h.addUser("usr_ada")
        await h.addUser("usr_bo")
        const c = await store.collections.create({ title: "C" })
        const s = await store.stories.submit((await store.stories.create({ collectionId: c.id, title: "S" })).id, "usr_ada")
        const results = await Promise.allSettled([
          store.stories.review(s.id, { approve: true, by: "usr_ada", note: null }),
          store.stories.review(s.id, { approve: false, by: "usr_bo", note: "No" }),
        ])
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
        expect(results.find((r) => r.status === "rejected")?.reason).toBeInstanceOf(WorkflowError)
        expect((await store.audit.forEntity("story", s.id)).map((e) => e.action)).toHaveLength(2) // submit + one review
      })

      it("lists stories waiting for review, oldest submission first", async () => {
        await h.addUser("usr_cora")
        const c = await store.collections.create({ title: "March" })
        const { story: withPoints } = await storyWithPoints(2)
        const first = await store.stories.create({ collectionId: c.id, title: "First" })
        const draft = await store.stories.create({ collectionId: c.id, title: "Still a draft" })
        await store.stories.submit(first.id, "usr_cora")
        await sleep(5)
        await store.stories.submit(withPoints.id, "usr_cora")
        expect(draft.status).toBe("draft")

        const queue = await store.stories.reviewQueue()
        expect(queue.map((s) => s.id)).toEqual([first.id, withPoints.id])
        expect(queue[0]).toMatchObject({ collectionTitle: "March", submittedByName: "usr_cora", chapterCount: 1, pointCount: 0 })
        expect(queue[1]).toMatchObject({ status: "in_review", pointCount: 2 })
        expect(await store.stories.countInReview()).toBe(2)

        await store.stories.review(first.id, { approve: true, by: "usr_cora", note: null })
        expect((await store.stories.reviewQueue()).map((s) => s.id)).toEqual([withPoints.id])
        expect(await store.stories.countInReview()).toBe(1)
      })

      it("keeps the status on edits that don't set one", async () => {
        await h.addUser("usr_cora")
        const c = await store.collections.create({ title: "C" })
        const s = await store.stories.submit((await store.stories.create({ collectionId: c.id, title: "S" })).id, "usr_cora")
        expect(await store.stories.update(s.id, { title: "Renamed" })).toMatchObject({ title: "Renamed", status: "in_review" })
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

    /* ───────────── vocabularies ───────────── */

    describe("vocab", () => {
      const issue = (id: string, position: number): Issue => ({
        id,
        label: id,
        lcshHeading: null,
        lcshUri: null,
        description: "",
        position,
      })
      const spaceType = (id: string, position: number): SpaceType => ({
        id,
        term: id,
        label: id,
        group: "Streets",
        access: "public",
        definition: "",
        useNote: "",
        helpText: "",
        source: "Getty AAT",
        sourceId: null,
        uri: null,
        position,
      })

      it("loads, updates and keeps rows, in list order", async () => {
        await store.vocab.upsert({ issues: [issue("racism", 1), issue("civil-rights", 0)], spaceTypes: [spaceType("bridges", 0)] })
        await store.vocab.upsert({ issues: [{ ...issue("racism", 1), label: "Racism" }], spaceTypes: [] })
        const issues = await store.vocab.issues()
        expect(issues.filter((i) => ["civil-rights", "racism"].includes(i.id))).toEqual([
          issue("civil-rights", 0),
          { ...issue("racism", 1), label: "Racism" },
        ])
        expect((await store.vocab.spaceTypes()).find((t) => t.id === "bridges")).toEqual(spaceType("bridges", 0))
      })

      it("labels points with issues and files with space types, refusing unknown ones", async () => {
        await store.vocab.upsert({ issues: [issue("racism", 0)], spaceTypes: [spaceType("bridges", 0)] })
        const file = { id: "med_aaaaaaaaaaaa", kind: "image" as const, url: "https://example.org/a.jpg" }
        const p = await store.points.create(pointInput({ issueIds: ["racism"], media: [{ ...file, spaceTypeId: "bridges" }] }))
        expect(p.issueIds).toEqual(["racism"])
        expect(p.media[0].spaceTypeId).toBe("bridges")
        expect(await store.points.get(p.id)).toEqual(p)

        // An edit that doesn't mention labels keeps them.
        expect((await store.points.update(p.id, { title: "Renamed" })).issueIds).toEqual(["racism"])

        await expect(store.points.create(pointInput({ issueIds: ["nope"] }))).rejects.toThrow(/Issue nope/)
        await expect(store.points.update(p.id, { media: [{ ...file, spaceTypeId: "nope" }] })).rejects.toThrow(
          /Space type nope/,
        )
        expect(await store.points.get(p.id)).toMatchObject({ title: "Renamed", issueIds: ["racism"] })
      })
    })

    /* ───────────── audit log ───────────── */

    describe("audit", () => {
      it("records each story move with who, why and the title", async () => {
        await h.addUser("usr_cora")
        await h.addUser("usr_ada")
        const c = await store.collections.create({ title: "C" })
        const s = await store.stories.create({ collectionId: c.id, title: "Bridge march" }, { createdBy: "usr_cora" })
        await store.stories.submit(s.id, "usr_cora")
        await sleep(2)
        await store.stories.review(s.id, { approve: false, by: "usr_ada", note: "Add dates" })
        await sleep(2)
        await store.stories.submit(s.id, "usr_cora")
        await sleep(2)
        await store.stories.review(s.id, { approve: true, by: "usr_ada", note: null })
        await sleep(2)
        await store.stories.withdraw(s.id, "usr_cora")

        const history = await store.audit.forEntity("story", s.id)
        expect(history.map((e) => [e.action, e.actorId, e.note])).toEqual([
          ["story.withdraw", "usr_cora", null],
          ["story.approve", "usr_ada", null],
          ["story.submit", "usr_cora", null],
          ["story.request_changes", "usr_ada", "Add dates"],
          ["story.submit", "usr_cora", null],
        ])
        expect(history[0]).toMatchObject({
          entityType: "story",
          entityId: s.id,
          actorName: "usr_cora",
          details: { title: "Bridge march" },
        })
        expect(history[0].id).toMatch(/^aud_/)
        expect(history[0].at).toMatch(ISO)
      })

      it("records anything else and keeps it after the thing is deleted", async () => {
        await h.addUser("usr_ada")
        const c = await store.collections.create({ title: "C" })
        const s = await store.stories.create({ collectionId: c.id, title: "Gone" })
        const entry = await store.audit.record({
          actorId: "usr_ada",
          action: "story.delete",
          entityType: "story",
          entityId: s.id,
          note: "  ",
          details: { title: "Gone" },
        })
        expect(entry).toMatchObject({ actorName: "usr_ada", note: null, details: { title: "Gone" } })
        await store.stories.delete(s.id)
        expect(await store.audit.forEntity("story", s.id)).toEqual([entry])
        const anonymous = await store.audit.record({ actorId: null, action: "story.delete", entityType: "story", entityId: "sty_x" })
        expect(anonymous).toMatchObject({ actorId: null, actorName: null, note: null, details: null })
        expect(await store.audit.forEntity("point", s.id)).toEqual([])
      })
    })

    /* ───────────── screening ───────────── */

    describe("screening", () => {
      const submit = (title: string) =>
        store.points.create(pointInput({ title }), PUBLIC_ORIGIN)

      it("accepts or rejects only waiting submissions, and logs each one", async () => {
        await h.addUser("usr_ada")
        const [a, b, c] = [await submit("A"), await submit("B"), await submit("C")]
        const staff = await store.points.create(pointInput({ title: "Staff" }))
        await sleep(5)

        const accepted = await store.points.screen([a.id, staff.id], { accept: true, by: "usr_ada" })
        expect(accepted.map((p) => p.id)).toEqual([a.id]) // the staff point was never waiting
        expect(accepted[0]).toMatchObject({ status: "accepted", screenedBy: "usr_ada", rejectedReason: null, updatedAt: a.updatedAt })
        expect(accepted[0].screenedAt).toMatch(ISO)

        const rejected = await store.points.screen([a.id, b.id, c.id], { accept: false, by: "usr_ada", reason: " Spam " })
        expect(rejected.map((p) => p.id).sort()).toEqual([b.id, c.id].sort()) // a was already accepted
        expect(rejected[0]).toMatchObject({ status: "rejected", rejectedReason: "Spam" })
        await expect(store.points.screen([b.id], { accept: false, by: "usr_ada", reason: "  " })).rejects.toThrow(WorkflowError)
        expect(await store.points.screen([], { accept: true, by: "usr_ada" })).toEqual([])

        const log = (id: string) => store.audit.forEntity("point", id)
        expect((await log(a.id)).map((e) => e.action)).toEqual(["point.accept"])
        expect(await log(b.id)).toMatchObject([{ action: "point.reject", note: "Spam", details: { title: "B" } }])
        expect(await store.points.countSubmitted()).toBe(0)
      })

      it("restores a rejected submission to the queue", async () => {
        await h.addUser("usr_ada")
        const p = await submit("Oops")
        await store.points.screen([p.id], { accept: false, by: "usr_ada", reason: "Blurry" })
        const back = await store.points.restore(p.id, "usr_ada")
        expect(back).toMatchObject({ status: "submitted", screenedAt: null, screenedBy: null, rejectedReason: null })
        expect(await store.points.countSubmitted()).toBe(1)
        await expect(store.points.restore(p.id, "usr_ada")).rejects.toThrow(/Only a rejected submission/)
        await expect(store.points.restore("pt_missing", "usr_ada")).rejects.toThrow(NotFoundError)
        expect((await store.audit.forEntity("point", p.id)).map((e) => e.action)).toEqual(["point.restore", "point.reject"])
      })

      it("deletes submissions as spam but never pool points", async () => {
        await h.addUser("usr_ada")
        const spam = await submit("Spam")
        const pool = await store.points.create(pointInput({ title: "Pool" }))
        const deleted = await store.points.deleteSubmissions([spam.id, pool.id], "usr_ada", "Deleted as spam")
        expect(deleted.map((p) => p.id)).toEqual([spam.id])
        expect(await store.points.get(spam.id)).toBeNull()
        expect(await store.points.get(pool.id)).not.toBeNull()
        expect(await store.audit.forEntity("point", spam.id)).toMatchObject([
          { action: "point.delete", actorId: "usr_ada", note: "Deleted as spam", details: { title: "Spam", status: "submitted" } },
        ])
      })

      it("purges rejections older than the cutoff, as the system", async () => {
        await h.addUser("usr_ada")
        const old = await submit("Old")
        const waiting = await submit("Waiting")
        await store.points.screen([old.id], { accept: false, by: "usr_ada", reason: "Off topic" })
        expect(await store.points.purgeRejected(new Date(Date.now() - 60_000))).toEqual([])
        const purged = await store.points.purgeRejected(new Date(Date.now() + 60_000))
        expect(purged.map((p) => p.id)).toEqual([old.id])
        expect(await store.points.get(waiting.id)).not.toBeNull()
        expect(await store.audit.forEntity("point", old.id)).toMatchObject([
          { action: "point.delete", actorId: null, details: { rejectedReason: "Off topic" } },
          { action: "point.reject" },
        ])
      })

      it("queues oldest first and lists rejections newest decision first", async () => {
        await h.addUser("usr_ada")
        const first = await submit("First")
        await sleep(5)
        const second = await submit("Second")
        await store.points.update(first.id, { title: "First, edited" })
        const queue = await store.points.page({ ...SCREENER, status: "submitted", sort: "oldest" })
        expect(queue.rows.map((p) => p.id)).toEqual([first.id, second.id])

        await store.points.screen([second.id], { accept: false, by: "usr_ada", reason: "x" })
        await sleep(5)
        await store.points.screen([first.id], { accept: false, by: "usr_ada", reason: "y" })
        const rejected = await store.points.page({ ...SCREENER, status: "rejected", sort: "screened" })
        expect(rejected.rows.map((p) => p.id)).toEqual([first.id, second.id])
      })
    })

    /* ───────────── public submissions ───────────── */

    describe("public submissions", () => {
      const photo = { id: "med_photo0000000", kind: "image" as const, url: "https://example.org/a.jpg" }

      it("records the terms and the submitter's hash, and never a staff creator", async () => {
        const p = await store.points.create(
          pointInput({ textType: "quote", textSourceUrl: "https://x.org/a" }),
          { ...PUBLIC_ORIGIN, submitterHash: "abc123" },
        )
        expect(p).toMatchObject({
          textType: "quote",
          textSourceUrl: "https://x.org/a",
          termsVersion: "test-terms",
          termsAgreedAt: p.createdAt,
          submitterHash: "abc123",
          processingStatus: "ready", // no files to process
          createdBy: null,
        })
        // Edits keep them.
        expect(await store.points.update(p.id, { title: "Renamed" })).toMatchObject({
          termsVersion: "test-terms",
          submitterHash: "abc123",
        })
        await expect(store.points.create(pointInput(), { source: "public", termsVersion: " " })).rejects.toThrow(
          WorkflowError,
        )
      })

      it("starts staff points without terms, and checks the new fields", async () => {
        const staff = await store.points.create(pointInput())
        expect(staff).toMatchObject({
          textType: "description",
          textSourceUrl: null,
          termsVersion: null,
          termsAgreedAt: null,
          submitterHash: null,
          processingStatus: "ready",
        })
        for (const bad of [
          { textSourceUrl: "javascript:alert(1)" },
          { textType: "poem" },
          { media: [{ ...photo, sourceUrl: "javascript:alert(1)" }] },
          { media: [{ ...photo, sourcingType: "stolen" }] },
        ]) {
          await expect(store.points.create(pointInput(bad as never)), JSON.stringify(bad)).rejects.toThrow()
        }
      })

      it("records where each file came from", async () => {
        const video = { id: "med_video0000000", kind: "video" as const, url: "https://example.org/b.mp4" }
        const own = await store.points.create(pointInput({ media: [{ ...photo, sourcingType: "own" }] }))
        const found = await store.points.create(
          pointInput({ media: [{ ...video, sourcingType: "online", sourceUrl: "https://news.example/clip" }] }),
        )
        expect((await store.points.get(own.id))?.media).toMatchObject([{ ...photo, sourcingType: "own" }])
        expect((await store.points.get(found.id))?.media).toMatchObject([
          { ...video, sourcingType: "online", sourceUrl: "https://news.example/clip" },
        ])
      })

      it("keeps submissions with files out of the queue until they're processed", async () => {
        await h.addUser("usr_ada")
        const withFiles = await store.points.create(pointInput({ media: [stored("med_queue0000000")] }), PUBLIC_ORIGIN)
        const noFiles = await store.points.create(pointInput(), PUBLIC_ORIGIN)
        expect(withFiles.processingStatus).toBe("processing")
        expect(await store.points.countSubmitted()).toBe(1)
        const queue = await store.points.page({ ...SCREENER, status: "submitted", processingStatus: "ready" })
        expect(queue.rows.map((p) => p.id)).toEqual([noFiles.id])
        // Can't be screened yet, even by id.
        expect(await store.points.screen([withFiles.id], { accept: true, by: "usr_ada" })).toEqual([])
      })

      it("forgets submitters' IP hashes after the cutoff", async () => {
        const p = await store.points.create(pointInput(), { ...PUBLIC_ORIGIN, submitterHash: "abc123" })
        expect(await store.points.clearSubmitterHashes(new Date(Date.now() - 60_000))).toBe(0)
        expect(await store.points.clearSubmitterHashes(new Date(Date.now() + 60_000))).toBe(1)
        expect((await store.points.get(p.id))?.submitterHash).toBeNull()
      })
    })

    /* ───────────── file processing and jobs ───────────── */

    describe("file processing", () => {
      // Jobs queued in one save have no order among them.
      const jobsFor = async (pointId: string) =>
        (await store.jobs.forPoint(pointId))
          .filter((j) => j.kind === "media.process")
          .map((j) => [mediaIdOf(j), j.status])
          .sort()

      it("queues a job for a saved file, in the same save", async () => {
        const external = { id: "med_ext00000000", kind: "image" as const, url: "https://example.org/a.jpg" }
        const tmp = { ...stored("med_tmp00000000"), storageKey: "tmp/med_tmp00000000/image.jpg" }
        const staff = await store.points.create(pointInput({ media: [stored("med_one00000000")] }))
        expect(await jobsFor(staff.id)).toEqual([["med_one00000000", "queued"]])
        // Staff points stay usable meanwhile.
        expect(staff.processingStatus).toBe("ready")
        // Only saved files (under points/): not links, not unsaved uploads.
        for (const file of [external, tmp]) {
          const p = await store.points.create(pointInput({ media: [file] }))
          expect(await jobsFor(p.id)).toEqual([])
        }

        // Editing queues only a file the point didn't have: the same file again queues nothing.
        await store.points.update(staff.id, { title: "Edited", media: staff.media })
        expect(await jobsFor(staff.id)).toEqual([["med_one00000000", "queued"]])
        await store.points.update(staff.id, { media: [stored("med_two00000000", "video")] })
        expect((await jobsFor(staff.id)).map(([id]) => id)).toEqual(["med_one00000000", "med_two00000000"])
      })

      it("never takes processing results from a form", async () => {
        const forged = { ...stored("med_forged000000"), processedAt: "2026-01-01T00:00:00.000Z", thumbnailKey: "points/med_other0000000/thumb.jpg" }
        const p = await store.points.create(pointInput({ media: [forged] }))
        expect(p.media[0]).not.toHaveProperty("processedAt")
        expect(p.media[0]).not.toHaveProperty("thumbnailKey")

        await store.points.mediaProcessed(p.id, forged.id, { storageKey: forged.storageKey, thumbnailKey: "points/med_forged000000/thumb.jpg" })
        const done = (await store.points.get(p.id))!.media[0]
        expect(done.processedAt).toMatch(ISO)
        // An edit sending other values keeps the real ones; the same file keeps them across edits.
        const edited = await store.points.update(p.id, { title: "Edited", media: [{ ...done, processedAt: "2020-01-01T00:00:00.000Z", thumbnailKey: "x" }] })
        expect(edited.media[0]).toMatchObject({ processedAt: done.processedAt, thumbnailKey: "points/med_forged000000/thumb.jpg" })
      })

      it("makes a submission ready once its file is processed", async () => {
        const p = await store.points.create(pointInput({ media: [stored("med_b0000000000", "video")] }), PUBLIC_ORIGIN)
        expect(p.processingStatus).toBe("processing")
        expect(await store.points.processingCounts()).toEqual({ processing: 1, failed: 0 })

        const result = (id: string, kind: string) => ({ storageKey: `points/${id}/${kind}`, thumbnailKey: `points/${id}/thumb.jpg` })
        // A key that isn't the file's (replaced meanwhile) or a missing file saves nothing.
        expect(await store.points.mediaProcessed(p.id, "med_b0000000000", result("med_b0000000000", "other.mp4"))).toBe("gone")
        expect(await store.points.mediaProcessed("pt_missing", "med_b0000000000", result("med_b0000000000", "video.mp4"))).toBe("gone")

        expect(await store.points.mediaProcessed(p.id, "med_b0000000000", result("med_b0000000000", "video.mp4"))).toBe("saved")
        const ready = (await store.points.get(p.id))!
        expect(ready.processingStatus).toBe("ready")
        expect(ready.media.map((m) => m.thumbnailKey)).toEqual(["points/med_b0000000000/thumb.jpg"])
        expect(ready.updatedAt).toBe(p.updatedAt) // not an edit
        expect(await store.points.countSubmitted()).toBe(1)
      })

      it("fails a submission whose file can't be processed, and retries it", async () => {
        const p = await store.points.create(pointInput({ media: [stored("med_bad00000000")] }), PUBLIC_ORIGIN)
        await store.points.mediaFailed(p.id, "med_bad00000000")
        expect((await store.points.get(p.id))!.processingStatus).toBe("failed")
        expect(await store.points.processingCounts()).toEqual({ processing: 0, failed: 1 })
        // Not in the queue, can't be screened.
        expect(await store.points.countSubmitted()).toBe(0)

        // The file still has a job waiting, so retrying queues nothing.
        expect(await store.points.retryProcessing(p.id)).toBe(0)
        const job = (await store.jobs.claim(["media.process"], 60)).job!
        expect(await store.jobs.fail(job.id, job.leaseToken!, "unreadable", { retry: false })).toMatchObject({ status: "failed" })
        // Once its job has given up, the file is queued again, and the submission waits again.
        expect(await store.points.retryProcessing(p.id)).toBe(1)
        expect((await store.points.get(p.id))!.processingStatus).toBe("processing")
        expect(
          (await store.jobs.forPoint(p.id))
            .filter((j) => j.kind === "media.process" && j.status === "queued")
            .map((j) => mediaIdOf(j)),
        ).toEqual([
          "med_bad00000000",
        ])
        await expect(store.points.retryProcessing("pt_missing")).rejects.toBeInstanceOf(NotFoundError)
      })

      it("waits for new files added to a submission before screening", async () => {
        const p = await store.points.create(pointInput(), PUBLIC_ORIGIN)
        expect(p.processingStatus).toBe("ready")
        const edited = await store.points.update(p.id, { media: [stored("med_late0000000")] })
        expect(edited.processingStatus).toBe("processing")
      })
    })

    describe("jobs", () => {
      /** `n` points with a stored file each: one queued job per point. */
      const queue = async (n: number) => {
        const jobs: Job[] = []
        for (let i = 0; i < n; i++) {
          const p = await store.points.create(pointInput({ media: [stored(`med_job${i}00000000`)] }))
          jobs.push(...(await store.jobs.forPoint(p.id)).filter((j) => j.kind === "media.process"))
        }
        return jobs
      }

      it("hands out due jobs oldest first, one worker each", async () => {
        const queued = await queue(3)
        const claims = await Promise.all([0, 1, 2, 3].map(() => store.jobs.claim(["media.process"], 60)))
        const got = claims.map((c) => c.job?.id).filter(Boolean)
        expect(new Set(got).size).toBe(3)
        expect(got.sort()).toEqual(queued.map((j) => j.id).sort())
        const running = (await store.jobs.get(queued[0].id))!
        expect(running).toMatchObject({ status: "running", attempts: 1 })
        expect(running.leaseToken).toBeTruthy()
        expect(Date.parse(running.leaseUntil!)).toBeGreaterThan(Date.now() + 50_000)
        expect((await store.jobs.claim(["media.process"], 60)).job).toBeNull()
      })

      it("completes only with the lease's token", async () => {
        const [job] = await queue(1)
        const { job: claimed } = await store.jobs.claim(["media.process"], 60)
        expect(await store.jobs.complete(job.id, "not-the-token")).toBe(false)
        expect(await store.jobs.fail(job.id, "not-the-token", "x")).toBeNull()
        expect(await store.jobs.complete(job.id, claimed!.leaseToken!)).toBe(true)
        expect(await store.jobs.get(job.id)).toMatchObject({ status: "done", leaseToken: null })
        expect(await store.jobs.complete(job.id, claimed!.leaseToken!)).toBe(false)
      })

      it("retries a failed job later, then gives up after its last attempt", async () => {
        const [job] = await queue(1)
        const first = (await store.jobs.claim(["media.process"], 60)).job!
        const retried = (await store.jobs.fail(job.id, first.leaseToken!, "network"))!
        expect(retried).toMatchObject({ status: "queued", lastError: "network", leaseToken: null })
        expect(Date.parse(retried.runAfter)).toBeGreaterThan(Date.now() + 20_000)
        // Not due yet.
        expect((await store.jobs.claim(["media.process"], 60)).job).toBeNull()

        // Out of attempts: failed, not queued again. (Ended leases count as attempts too.)
        await h.reset()
        const [tired] = await queue(1)
        for (let i = 0; i < 4; i++) {
          await store.jobs.claim(["media.process"], 0)
          await sleep(5)
        }
        const fifth = (await store.jobs.claim(["media.process"], 60)).job!
        expect(fifth.attempts).toBe(5)
        expect(await store.jobs.fail(tired.id, fifth.leaseToken!, "network")).toMatchObject({ status: "failed" })

        // A failure trying again can't fix: given up at once.
        await h.reset()
        const [last] = await queue(1)
        const c = (await store.jobs.claim(["media.process"], 60)).job!
        expect(await store.jobs.fail(last.id, c.leaseToken!, "unreadable", { retry: false })).toMatchObject({
          status: "failed",
          attempts: 1,
        })
      })

      it("takes a job back from a worker whose lease ended, and fails it on the last attempt", async () => {
        const [job] = await queue(1)
        const first = (await store.jobs.claim(["media.process"], 0)).job!
        await sleep(5)
        const second = (await store.jobs.claim(["media.process"], 0)).job!
        expect(second.id).toBe(job.id)
        expect(second.attempts).toBe(2)
        // The first worker can't finish it any more.
        expect(await store.jobs.complete(job.id, first.leaseToken!)).toBe(false)

        for (let i = 3; i <= 5; i++) {
          await sleep(5)
          expect((await store.jobs.claim(["media.process"], 0)).job?.attempts).toBe(i)
        }
        await sleep(5)
        const { job: none, timedOut } = await store.jobs.claim(["media.process"], 0)
        expect(none).toBeNull()
        expect(timedOut.map((j) => [j.id, j.status])).toEqual([[job.id, "failed"]])
      })

      it("deletes finished jobs after a while", async () => {
        const [a, b] = await queue(2)
        const c1 = (await store.jobs.claim(["media.process"], 60)).job!
        await store.jobs.complete(c1.id, c1.leaseToken!)
        expect(await store.jobs.purgeFinished(new Date(Date.now() - 60_000))).toBe(0)
        expect(await store.jobs.purgeFinished(new Date(Date.now() + 60_000))).toBe(1)
        expect(await store.jobs.get(c1.id)).toBeNull()
        // The queued one stays.
        expect((await store.jobs.get(c1.id === a.id ? b.id : a.id))?.status).toBe("queued")
      })
    })

    /* ───────────── places ───────────── */

    describe("places", () => {
      const seaport = { neighbourhood: "Seaport", city: "New York", region: "New York", country: "United States", countryCode: "US" }
      const geocodeJobs = async (pointId: string) =>
        (await store.jobs.forPoint(pointId)).filter((j) => j.kind === "point.geocode" && j.status === "queued").length

      it("queues a lookup for a new point, unless its place is given", async () => {
        const p = await store.points.create(pointInput())
        expect(p).toMatchObject({ neighbourhood: null, city: null, country: null, placeGeocodedAt: null })
        expect(await geocodeJobs(p.id)).toBe(1)

        const known = await store.points.create(pointInput(), undefined, { place: seaport })
        expect(known).toMatchObject(seaport)
        expect(known.placeGeocodedAt).toMatch(ISO)
        expect(await geocodeJobs(known.id)).toBe(0)
      })

      it("records a lookup only while the point is still where it was looked up", async () => {
        const p = await store.points.create(pointInput())
        expect(await store.points.setPlace(p.id, seaport, [0, 0])).toBe("moved")
        expect(await store.points.setPlace("pt_missing", seaport, p.location)).toBe("gone")
        expect(await store.points.setPlace(p.id, seaport, p.location)).toBe("saved")
        const got = (await store.points.get(p.id))!
        expect(got).toMatchObject(seaport)
        expect(got.updatedAt).toBe(p.updatedAt) // not an edit
        // The area is searchable.
        expect((await store.points.search({ ...STAFF, q: "seaport" })).ids).toEqual([p.id])
      })

      it("forgets the area and looks it up again when the point moves", async () => {
        const p = await store.points.create(pointInput(), undefined, { place: seaport })
        const edited = await store.points.update(p.id, { title: "Renamed" })
        expect(edited).toMatchObject(seaport)
        expect(await geocodeJobs(p.id)).toBe(0)

        const moved = await store.points.update(p.id, { location: [-73.95, 40.68] })
        expect(moved).toMatchObject({ neighbourhood: null, city: null, placeGeocodedAt: null })
        expect(await geocodeJobs(p.id)).toBe(1)

        // Moved with the new area already known (an obscured point's true spot): no lookup.
        const again = await store.points.update(p.id, { location: [-73.9, 40.6] }, { place: seaport })
        expect(again).toMatchObject(seaport)
        expect(await geocodeJobs(p.id)).toBe(1)
      })

      it("keeps an obscured point's area when it's saved again without moving", async () => {
        const p = await store.points.create(
          pointInput({ locationPrecision: "obscured", locationRadiusM: 500 }),
          undefined,
          { place: seaport },
        )
        // The form sends back the stored (shifted) center.
        const saved = await store.points.update(p.id, { location: p.location, title: "Edited" })
        expect(saved).toMatchObject(seaport)
        expect(saved.location).toEqual(p.location)
      })
    })

    /* ───────────── reports and moderation ───────────── */

    describe("moderation", () => {
      const pointTarget = (id: string): ReportTarget => ({ type: "point", id })
      let n = 0
      const report = (target: ReportTarget, who: string, reason: ReportReason = "harassment", extra: Partial<ReportInput> = {}) =>
        store.moderation.report({
          target,
          reason,
          // Different words each time: the same words as another report count as spam.
          justification: `What ${who} saw there is not okay (${++n}).`,
          reporterKey: `cookie:${who}`,
          ...extra,
        })
      const heldAt = async (id: string) => (await store.points.get(id))!.heldAt
      /** The item's audit actions, sorted: entries made in the same millisecond have no order. */
      const actions = async (target: ReportTarget) =>
        (await store.audit.forEntity(target.type, target.id)).map((e) => e.action).sort()

      /** A point that's public: accepted, in a published story. */
      async function publicPoint() {
        const { story, points } = await storyWithPoints(1)
        await publish(story.id)
        return { story: (await store.stories.get(story.id))!, point: points[0] }
      }

      it("holds a point on the first severe report, taking it off the public site", async () => {
        const { point } = await publicPoint()
        expect(await store.points.detail(point.id, PUBLIC)).not.toBeNull()

        const outcome = await report(pointTarget(point.id), "ann", "personal-info", { ipHash: "ip-a" })
        expect(outcome).toMatchObject({
          status: "recorded",
          held: true,
          report: { target: pointTarget(point.id), reason: "personal-info", severe: true, spam: false, status: "open" },
        })
        expect((await store.points.get(point.id))!.heldReason).toMatch(/^Reported: Shares personal information/)
        expect(await store.points.detail(point.id, PUBLIC)).toBeNull()
        expect(await actions(pointTarget(point.id))).toEqual(["point.hold"])
      })

      it("holds for other reasons once 3 different people report it", async () => {
        const { point } = await publicPoint()
        const t = pointTarget(point.id)
        expect(await report(t, "ann")).toMatchObject({ held: false })
        expect(await report(t, "bo", "misleading")).toMatchObject({ held: false })
        expect(await heldAt(point.id)).toBeNull()
        expect(await report(t, "cy", "graphic")).toMatchObject({ held: true })
        expect(await heldAt(point.id)).toMatch(ISO)
        // Already held: later reports are recorded without another hold.
        expect(await report(t, "dee", "personal-info")).toMatchObject({ status: "recorded", held: false })
        expect(await actions(t)).toEqual(["point.hold"])
      })

      it("takes one report per item per person, by cookie or by the day's IP", async () => {
        const { point } = await publicPoint()
        const t = pointTarget(point.id)
        await report(t, "ann", "harassment", { ipHash: "ip-a" })
        expect(await report(t, "ann", "graphic")).toEqual({ status: "duplicate" })
        expect(await report(t, "new-cookie", "graphic", { ipHash: "ip-a" })).toEqual({ status: "duplicate" })
        // Another item is fine.
        const other = await store.points.create(pointInput())
        expect(await report(pointTarget(other.id), "ann")).toMatchObject({ status: "recorded" })
        await expect(report(pointTarget("pt_missing00000"), "ann")).rejects.toThrow(NotFoundError)
      })

      it("keeps spam without letting it hold anything", async () => {
        const { point } = await publicPoint()
        const t = pointTarget(point.id)
        expect(await report(t, "ann", "personal-info", { spam: true })).toMatchObject({ held: false, report: { spam: true } })
        // The same words as another report (spacing and case aside) count as spam too, on any item.
        const other = await store.points.create(pointInput())
        const copied = { justification: "  this is FAKE   news " }
        await report(pointTarget(other.id), "bo", "misleading", { justification: "This is fake news" })
        expect(await report(t, "cy", "threats", copied)).toMatchObject({ held: false, report: { spam: true } })
        for (const who of ["dee", "eve"]) await report(t, who, "misleading", { spam: true })
        expect(await heldAt(point.id)).toBeNull()
      })

      it("holds once, when reports arrive together", async () => {
        const { point } = await publicPoint()
        const t = pointTarget(point.id)
        const outcomes = await Promise.all(["a", "b", "c", "d", "e"].map((who) => report(t, who)))
        expect(outcomes.filter((o) => o.status === "recorded" && o.held)).toHaveLength(1)
        expect(await actions(t)).toEqual(["point.hold"])
      })

      it("lists reported and held items, severe first, then oldest", async () => {
        const by = await staffUser()
        const [quiet, severe, heldOnly] = [
          await store.points.create(pointInput({ title: "Quiet" })),
          await store.points.create(pointInput({ title: "Severe" })),
          await store.points.create(pointInput({ title: "Held by an admin" })),
        ]
        const collection = await store.collections.create({ title: "C" })
        const story = await store.stories.create({ collectionId: collection.id, title: "A story" })
        const untouched = await store.points.create(pointInput({ title: "Untouched" }))

        await report({ type: "story", id: story.id }, "ann")
        await sleep(5)
        await report(pointTarget(quiet.id), "ann", "spam", { spam: true })
        await sleep(5)
        await store.moderation.hold(pointTarget(heldOnly.id), "  Looks like a home  ", by)
        await sleep(5)
        await report(pointTarget(severe.id), "ann", "threats")
        await report(pointTarget(severe.id), "bo", "other")

        const queue = await store.moderation.queue()
        expect(queue.map((i) => i.title)).toEqual(["Severe", "A story", "Quiet", "Held by an admin"])
        expect(queue.map((i) => i.target.id)).not.toContain(untouched.id)
        const [first, , quietItem, heldItem] = queue
        expect(first).toMatchObject({ target: pointTarget(severe.id), status: "accepted", severe: true })
        expect(first.reports.map((r) => r.reason)).toEqual(["other", "threats"]) // newest first
        expect(first.since).toBe(first.reports[1].createdAt)
        expect(quietItem).toMatchObject({ severe: false, heldAt: null })
        expect(heldItem).toMatchObject({ reports: [], heldReason: "Looks like a home", since: heldItem.heldAt })
        expect(queue[1]).toMatchObject({ target: { type: "story", id: story.id }, status: "draft" })
        expect(await store.moderation.countQueue()).toBe(4)
        expect(await actions(pointTarget(heldOnly.id))).toEqual(["point.hold"])
      })

      it("keeps an item up: reports closed, hold released, and that reason needs more people next time", async () => {
        const by = await staffUser()
        const { point } = await publicPoint()
        const t = pointTarget(point.id)
        await report(t, "ann", "personal-info")
        expect(await store.moderation.decide(t, { action: "keep", by, note: "Public figure, public event" })).toEqual({ deleted: null })
        expect(await heldAt(point.id)).toBeNull()
        expect(await store.points.detail(point.id, PUBLIC)).not.toBeNull()
        expect(await store.moderation.queue()).toEqual([])
        const release = (await store.audit.forEntity("point", point.id)).find((e) => e.action === "point.release")
        expect(release).toMatchObject({ action: "point.release", actorId: by, note: "Public figure, public event" })
        expect(release?.details).toMatchObject({ decision: "keep", reports: 1 })

        // The same severe reason no longer holds on the first report, but does with 6 people.
        for (const who of ["b", "c", "d", "e", "f"]) {
          expect(await report(t, who, "personal-info")).toMatchObject({ held: false })
        }
        expect(await report(t, "g", "personal-info")).toMatchObject({ held: true })
      })

      it("still holds at once for a severe reason that wasn't kept", async () => {
        const by = await staffUser()
        const { point } = await publicPoint()
        const t = pointTarget(point.id)
        await report(t, "ann", "personal-info")
        await store.moderation.decide(t, { action: "keep", by, note: "" })
        expect(await report(t, "bo", "threats")).toMatchObject({ held: true })
      })

      it("releases a fixed item with its reports upheld", async () => {
        const by = await staffUser()
        const { point } = await publicPoint()
        const t = pointTarget(point.id)
        await report(t, "ann", "puts-at-risk")
        await store.moderation.decide(t, { action: "fixed", by, note: "Obscured the location" })
        expect(await heldAt(point.id)).toBeNull()
        // Upheld, not kept: the reason still holds at once.
        expect(await report(t, "bo", "puts-at-risk")).toMatchObject({ held: true })
        const release = (await store.audit.forEntity("point", point.id)).find((e) => e.action === "point.release")
        expect(release?.details).toMatchObject({ decision: "fixed" })
      })

      it("removes a point: rejected (purged later), or deleted at once", async () => {
        const by = await staffUser()
        const { point, story } = await publicPoint()
        const t = pointTarget(point.id)
        await report(t, "ann", "sexual-or-minor")
        expect(await store.moderation.decide(t, { action: "remove", by, note: "Shows a child" })).toEqual({ deleted: null })
        expect(await store.points.get(point.id)).toMatchObject({
          status: "rejected",
          screenedBy: by,
          rejectedReason: "Shows a child",
          heldAt: null,
        })
        expect(await store.points.detail(point.id, PUBLIC)).toBeNull()
        expect(await store.points.detail(point.id, STAFF)).toBeNull() // out of the pool too
        expect((await store.stories.getDetail(story.id, PUBLIC))!.chapters[0].points).toEqual([])
        expect(await actions(t)).toEqual(["point.hold", "point.remove"])

        const other = await store.points.create(pointInput({ title: "Other" }))
        await report(pointTarget(other.id), "ann", "personal-info")
        const { deleted } = await store.moderation.decide(pointTarget(other.id), { action: "remove", by, note: "Home address", deleteNow: true })
        expect(deleted).toMatchObject({ id: other.id, title: "Other" })
        expect(await store.points.get(other.id)).toBeNull()
        expect(await store.moderation.queue()).toEqual([])
        expect(await actions(pointTarget(other.id))).toEqual(["point.hold", "point.remove"])
      })

      it("takes a story offline: back to draft with a note for its curators", async () => {
        const by = await staffUser()
        const { story } = await publicPoint()
        const t: ReportTarget = { type: "story", id: story.id }
        await report(t, "ann", "threats")
        expect(await store.stories.getDetail(story.id, PUBLIC)).toBeNull()
        await store.moderation.decide(t, { action: "remove", by, note: "Remove the threatening chapter" })
        expect(await store.stories.get(story.id)).toMatchObject({
          status: "draft",
          reviewedBy: by,
          reviewNote: "Remove the threatening chapter",
          heldAt: null,
        })
        expect(await actions(t)).toEqual(["story.approve", "story.hold", "story.remove", "story.submit"])
      })

      it("only takes down points that are accepted", async () => {
        const by = await staffUser()
        const p = await store.points.create(pointInput(), PUBLIC_ORIGIN)
        const hold = () => store.moderation.hold(pointTarget(p.id), "Shows a home", by)
        await expect(hold()).rejects.toThrow(WorkflowError) // waiting for screening
        await store.points.setStatus(p.id, "rejected")
        await expect(hold()).rejects.toThrow(WorkflowError)
        expect(await heldAt(p.id)).toBeNull()
        expect(await store.moderation.countQueue()).toBe(0)
        await store.points.setStatus(p.id, "accepted")
        await hold()
        expect(await heldAt(p.id)).toMatch(ISO)
      })

      it("refuses decisions on items that are gone", async () => {
        const by = await staffUser()
        await expect(store.moderation.decide(pointTarget("pt_missing00000"), { action: "keep", by, note: "" })).rejects.toThrow(NotFoundError)
        await expect(store.moderation.hold({ type: "story", id: "sty_missing0000" }, "x", by)).rejects.toThrow(NotFoundError)
      })

      it("forgets reporters' IP hashes and purges closed reports", async () => {
        const by = await staffUser()
        const { point } = await publicPoint()
        const t = pointTarget(point.id)
        await report(t, "ann", "harassment", { ipHash: "ip-a" })
        await sleep(5)
        const cutoff = new Date()
        await sleep(5)
        await report(t, "bo", "harassment", { ipHash: "ip-b" })
        expect(await store.moderation.clearIpHashes(cutoff)).toBe(1)
        // ann's IP is forgotten, so only her cookie still matches; bo's IP still does.
        expect(await report(t, "ann-again", "graphic", { ipHash: "ip-a" })).toMatchObject({ status: "recorded" })
        expect(await report(t, "bo-again", "graphic", { ipHash: "ip-b" })).toEqual({ status: "duplicate" })

        expect(await store.moderation.purgeClosed(new Date())).toBe(0) // all still open
        await store.moderation.decide(t, { action: "keep", by, note: "" })
        await sleep(5)
        expect(await store.moderation.purgeClosed(new Date())).toBe(3)
      })
    })

    /* ───────────── rate limits ───────────── */

    describe("limits", () => {
      it("counts hits in a window and refuses past the max", async () => {
        const limit = { max: 2, windowSeconds: 60 }
        const results = []
        for (let i = 0; i < 3; i++) results.push(await store.limits.hit("submit:a", limit))
        expect(results.map((r) => [r.allowed, r.count])).toEqual([
          [true, 1],
          [true, 2],
          [false, 3],
        ])
        expect(results[2].retryAfterSeconds).toBeGreaterThan(55)
        expect(results[2].retryAfterSeconds).toBeLessThanOrEqual(60)
        // Keys are separate.
        expect(await store.limits.hit("submit:b", limit)).toMatchObject({ allowed: true, count: 1 })
      })

      it("counts concurrent hits exactly", async () => {
        const limit = { max: 5, windowSeconds: 60 }
        const results = await Promise.all(Array.from({ length: 8 }, () => store.limits.hit("burst", limit)))
        expect(results.map((r) => r.count).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
        expect(results.filter((r) => r.allowed)).toHaveLength(5)
      })

      it("starts a new window once the old one ends, and purges ended ones", async () => {
        const limit = { max: 1, windowSeconds: 0.05 }
        expect((await store.limits.hit("k", limit)).allowed).toBe(true)
        expect((await store.limits.hit("k", limit)).allowed).toBe(false)
        await sleep(80)
        expect(await store.limits.hit("k", limit)).toMatchObject({ allowed: true, count: 1 })
        await sleep(80)
        expect(await store.limits.purgeExpired(new Date())).toBe(1)
        expect(await store.limits.purgeExpired(new Date())).toBe(0)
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
