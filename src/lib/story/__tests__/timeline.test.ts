import { describe, expect, it } from "vitest"
import type { ChapterWithPoints, Point } from "@/lib/domain/schema"
import { NO_PLACE } from "@/lib/domain/schema"
import { activeItemAt, buildTimeline, MIN_POINT_SECONDS, playbackRateAt } from "../timeline"

const point = (id: string, capturedAt: string | null): Point => ({
  id,
  title: id,
  description: "",
  location: [0, 0],
  locationPrecision: "exact",
  textType: "description",
  textSourceUrl: null,
  ...NO_PLACE,
  placeGeocodedAt: null,
  source: "staff",
  createdBy: null,
  locationRadiusM: null,
  placeName: "",
  capturedAt,
  timePrecision: "exact",
  tags: [],
  issueIds: [],
  media: [],
  createdAt: "",
  updatedAt: "",
})

const chapter = (id: string, points: Point[]): ChapterWithPoints =>
  ({
    id,
    storyId: "sty_x",
    position: 0,
    title: id,
    narrative: "",
    connection: "timeline",
    route: [],
    points: points.map((p, i) => ({ chapterId: id, pointId: p.id, position: i, note: "", point: p })),
  }) as unknown as ChapterWithPoints

describe("buildTimeline", () => {
  it("gives points that share a time their own spot, so each can be jumped to", () => {
    // An untimed point borrows its neighbour's time, so both land on 12:09.
    const tl = buildTimeline({
      chapters: [
        chapter("ch_a", [
          point("untimed", null),
          point("timed", "2026-11-23T12:09"),
          point("same", "2026-11-23T12:09"),
        ]),
      ],
    })
    const pos = tl.items.map((it) => it.pos)
    expect(new Set(pos).size).toBe(3)
    for (const it of tl.items) expect(activeItemAt(tl, it.pos + 1e-4)?.point.id).toBe(it.point.id)
  })

  it("keeps spread points inside their chapter", () => {
    const many = Array.from({ length: 30 }, (_, i) => point(`p${i}`, "2026-11-23T12:00"))
    const tl = buildTimeline({ chapters: [chapter("ch_a", many), chapter("ch_b", [point("q", "2026-11-23T12:30")])] })
    const [a, b] = tl.chapters
    for (const it of tl.items.filter((x) => x.chapterIndex === 0)) {
      expect(it.pos).toBeGreaterThanOrEqual(a.p0)
      expect(it.pos).toBeLessThan(a.p1)
      expect(activeItemAt(tl, it.pos + 1e-4)?.point.id).toBe(it.point.id)
    }
    expect(b.p0).toBe(a.p1)
  })
})

describe("playbackRateAt", () => {
  it("keeps close points on screen long enough, and plays to the end", () => {
    const close = Array.from({ length: 6 }, (_, i) => point(`p${i}`, "2026-11-23T12:00"))
    const tl = buildTimeline({ chapters: [chapter("ch_a", close), chapter("ch_b", [point("q", "2026-11-23T18:00")])] })
    const dt = 1 / 60
    const shown = new Map<string, number>()
    let p = 0
    for (let i = 0; i < 60 * 300 && p < 1; i++) {
      const id = activeItemAt(tl, p)!.point.id
      shown.set(id, (shown.get(id) ?? 0) + dt)
      p += dt * playbackRateAt(tl, p, 30)
    }
    expect(p).toBeGreaterThanOrEqual(1)
    expect(shown.size).toBe(7)
    for (const s of shown.values()) expect(s).toBeGreaterThan(MIN_POINT_SECONDS - 0.1)
  })

  it("plays at the normal rate when points are far apart", () => {
    const tl = buildTimeline({
      chapters: [chapter("ch_a", [point("a", "2026-11-23T12:00"), point("b", "2026-11-23T14:00")])],
    })
    expect(playbackRateAt(tl, 0.5, 30)).toBeCloseTo(1 / 30)
  })
})
