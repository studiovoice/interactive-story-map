/**
 * Migration 0021 (one file per point): a point with several files is split into one point per
 * file, and what's about a moved file (its processing job, reports about it) follows it.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { eq, sql } from "drizzle-orm"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { MediaAsset } from "@/lib/domain/schema"
import { chapterPoints, chapters, collections, jobs, points, reports, stories } from "@/lib/data/drizzle/schema"

const migrationsFolder = path.resolve(__dirname, "../../../../drizzle")
const TAG = "0021_one_file_per_point"

const file = (id: string, kind: MediaAsset["kind"] = "image"): MediaAsset => ({
  id,
  kind,
  source: "storage",
  storageKey: `points/${id}/${kind}.jpg`,
})

describe(`migration ${TAG}`, () => {
  const before = mkdtempSync(path.join(tmpdir(), "migrations-"))
  let close: () => Promise<void>
  let rows: (typeof points.$inferSelect)[]
  let db: Awaited<ReturnType<typeof setup>>

  async function setup() {
    const { PGlite } = await import("@electric-sql/pglite")
    const { postgis } = await import("@electric-sql/pglite-postgis")
    const { pg_trgm } = await import("@electric-sql/pglite/contrib/pg_trgm")
    const { drizzle } = await import("drizzle-orm/pglite")
    const { migrate } = await import("drizzle-orm/pglite/migrator")
    const client = await PGlite.create({ extensions: { postgis, pg_trgm } })
    close = () => client.close()
    const db = drizzle(client)
    return Object.assign(db, { migrateFrom: (folder: string) => migrate(db, { migrationsFolder: folder }) })
  }

  beforeAll(async () => {
    // Every migration before this one.
    cpSync(migrationsFolder, before, { recursive: true })
    const journalPath = path.join(before, "meta/_journal.json")
    const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] }
    const at = journal.entries.findIndex((e) => e.tag === TAG)
    expect(at).toBeGreaterThan(0)
    writeFileSync(journalPath, JSON.stringify({ ...journal, entries: journal.entries.slice(0, at) }))

    db = await setup()
    await db.migrateFrom(before)

    const now = new Date("2026-03-15T09:00:00.000Z")
    const point = (id: string, media: MediaAsset[]) => ({
      id,
      title: `Point ${id}`,
      description: "What happened",
      location: [-73.99, 40.7] as [number, number],
      locationPrecision: "exact" as const,
      timePrecision: "exact" as const,
      capturedAt: "2026-03-14T10:00:00",
      tags: ["march"],
      issueIds: [],
      source: "public" as const,
      status: "accepted" as const,
      media,
      searchText: `point ${id}`,
      createdAt: now,
      updatedAt: now,
    })
    // The insert below names every column of today's table, so add the newer ones while it runs.
    await db.execute(sql`alter table points add column guestbook text`)
    await db.insert(points).values([
      point("pt_many0000000", [file("med_first0000000"), file("med_second000000", "video"), file("med_third0000000")]),
      point("pt_one00000000", [file("med_only00000000")]),
      point("pt_none0000000", []),
    ])
    await db.execute(sql`alter table points drop column guestbook`)
    await db.insert(collections).values({ id: "col_c000000000", title: "C", createdAt: now, updatedAt: now })
    await db
      .insert(stories)
      .values({ id: "sty_s000000000", collectionId: "col_c000000000", title: "S", status: "draft", createdAt: now, updatedAt: now })
    await db
      .insert(chapters)
      .values({ id: "ch_c0000000000", storyId: "sty_s000000000", position: 0, title: "One", connection: "timeline" })
    await db.insert(chapterPoints).values({ chapterId: "ch_c0000000000", pointId: "pt_many0000000", position: 0 })
    await db.insert(jobs).values([
      { id: "job_first000000", kind: "media.process", payload: { pointId: "pt_many0000000", mediaId: "med_first0000000" } },
      { id: "job_second00000", kind: "media.process", payload: { pointId: "pt_many0000000", mediaId: "med_second000000" } },
    ])
    const report = { reason: "personal-info" as const, severe: true, justification: "", createdAt: now }
    await db.insert(reports).values([
      { ...report, id: "rpt_whole000000", pointId: "pt_many0000000", reporterKey: "a" },
      { ...report, id: "rpt_third000000", pointId: "pt_many0000000", reporterKey: "b" },
    ])
    // Raw: a later migration drops the column, so it's not in the schema.
    await db.execute(sql`update reports set media_id = 'med_third0000000' where id = 'rpt_third000000'`)

    await db.migrateFrom(migrationsFolder)
    rows = await db.select().from(points).orderBy(points.createdAt, points.id)
  })

  afterAll(async () => {
    await close?.()
    rmSync(before, { recursive: true, force: true })
  })

  /** A point's fields minus what a copy gets of its own. */
  const withoutOwnFields = (p: (typeof rows)[number]) =>
    Object.fromEntries(Object.entries(p).filter(([k]) => !["id", "media", "updatedAt"].includes(k)))
  const owner = (mediaId: string) => rows.find((p) => p.media.some((m) => m.id === mediaId))!

  it("leaves every point with at most one file, and loses no file", () => {
    expect(rows).toHaveLength(5)
    for (const p of rows) expect(p.media.length).toBeLessThanOrEqual(1)
    expect(rows.flatMap((p) => p.media.map((m) => m.id)).sort()).toEqual(
      ["med_first0000000", "med_only00000000", "med_second000000", "med_third0000000"].sort(),
    )
  })

  it("keeps the first file on the original point, and copies its fields to the new ones", () => {
    expect(owner("med_first0000000").id).toBe("pt_many0000000")
    expect(owner("med_only00000000").id).toBe("pt_one00000000")
    const original = rows.find((p) => p.id === "pt_many0000000")!
    for (const mediaId of ["med_second000000", "med_third0000000"]) {
      const copy = owner(mediaId)
      expect(copy.id).toMatch(/^pt_[0-9a-z]{12}$/)
      expect(withoutOwnFields(copy)).toEqual(withoutOwnFields(original))
    }
    expect(owner("med_second000000").media[0]).toMatchObject({ kind: "video" })
  })

  it("keeps stories on the original point", async () => {
    expect(await db.select().from(chapterPoints)).toEqual([
      expect.objectContaining({ chapterId: "ch_c0000000000", pointId: "pt_many0000000" }),
    ])
  })

  it("moves a moved file's job and reports along with it", async () => {
    const [first] = await db.select().from(jobs).where(eq(jobs.id, "job_first000000"))
    const [second] = await db.select().from(jobs).where(eq(jobs.id, "job_second00000"))
    expect(first.payload).toEqual({ pointId: "pt_many0000000", mediaId: "med_first0000000" })
    expect(second.payload).toEqual({ pointId: owner("med_second000000").id, mediaId: "med_second000000" })

    const byId = Object.fromEntries(
      (await db.select({ id: reports.id, pointId: reports.pointId }).from(reports)).map((r) => [r.id, r.pointId]),
    )
    expect(byId).toEqual({ rpt_whole000000: "pt_many0000000", rpt_third000000: owner("med_third0000000").id })
  })

  it("leaves no temporary tables behind", async () => {
    const res = await db.execute(sql`select count(*)::int as n from pg_tables where tablename like 'point_split%'`)
    expect((res as unknown as { rows: { n: number }[] }).rows[0].n).toBe(0)
  })
})
