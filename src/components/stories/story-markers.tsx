"use client"

import { LayersIcon } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { MapMarker } from "@/components/map/map-marker"
import { useMap } from "@/components/map/map-view"
import { StackList } from "@/components/map/stack-list"
import { PointMedia } from "@/components/points/point-media"
import type { LngLat } from "@/lib/domain/schema"
import { stackByLocation } from "@/lib/geo"
import { hasVideo } from "@/lib/points/media"
import type { Timeline, TimelineItem } from "@/lib/story/timeline"
import { DATE_UNKNOWN, formatClock, formatDateTime, formatTime } from "@/lib/time"
import { cn } from "@/lib/utils"

const timeLabel = (it: TimelineItem) => (it.time === null ? "" : (it.approx ? "≈ " : "") + formatTime(it.time))

/**
 * The story's points during playback, each appearing when the story reaches it. HTML markers, unlike
 * the other maps' `PointsLayer`: they pop in, pulse and show their time.
 *
 * Points on the same spot share one pill, which appears with the first of them and lists them all
 * when clicked. Later ones are listed too: picking one rewinds the story to it, and a list of only
 * what's been shown would then lose the rest.
 */
export function StoryMarkers({
  timeline,
  p,
  active,
  onJump,
  onOpenList,
}: {
  timeline: Timeline
  /** Playback progress, 0 to 1. */
  p: number
  active: TimelineItem | null
  onJump: (item: TimelineItem) => void
  onOpenList: () => void
}) {
  const { map } = useMap()
  /** The spot whose list is open (its first item's index), and where that is on screen. */
  const [open, setOpen] = useState<{ key: number; lngLat: LngLat; at: { x: number; y: number } } | null>(null)

  const spots = useMemo(
    () => stackByLocation(timeline.items.map((item) => ({ item, location: item.point.location }))),
    [timeline],
  )

  useEffect(() => {
    const close = () => setOpen(null)
    // Opened while the camera was still flying to a chapter: stay on the spot.
    const track = () => setOpen((cur) => cur && { ...cur, at: map.project(cur.lngLat) })
    map.on("click", close)
    map.on("movestart", close)
    map.on("move", track)
    return () => {
      map.off("click", close)
      map.off("movestart", close)
      map.off("move", track)
    }
  }, [map])

  function pick(item: TimelineItem) {
    setOpen(null)
    onJump(item)
  }

  const listed = open && spots.find((s) => s[0].item.index === open.key)

  return (
    <>
      {spots.map((spot) => {
        const items = spot.map((s) => s.item)
        const first = items[0]
        const stacked = items.length > 1
        const lngLat = spot[0].location
        // The last one the story has reached (items are in playback order).
        const shown = items.findLast((it) => p >= it.pos)
        const isActive = !!shown && active?.index === shown.index
        const live = !!shown && !isActive && p - shown.pos < 0.025
        const isOpen = open?.key === first.index
        return (
          <MapMarker
            key={first.index}
            lngLat={lngLat}
            title={
              !stacked ? first.point.title : isOpen ? undefined : `${items.length} points here · click to see them`
            }
            className={cn(
              "mk",
              stacked && "stack",
              !stacked && hasVideo(first.point.media) && "video",
              !stacked && first.approx && "approx",
              !shown && "hid",
              isActive && "active live",
              live && "live",
              shown && !live && !isActive && "past",
            )}
            onClick={() => {
              if (!stacked) return pick(first)
              if (isOpen) return setOpen(null)
              onOpenList()
              setOpen({ key: first.index, lngLat, at: map.project(lngLat) })
            }}
          >
            <i className="pulse" />
            {stacked ? (
              <span className="pill">
                <LayersIcon aria-hidden />
                {items.length}
              </span>
            ) : (
              <i className="body">
                <svg viewBox="0 0 7 8">
                  <path d="M0 0v8l7-4z" />
                </svg>
              </i>
            )}
            <span className="tm">{timeLabel(shown ?? first)}</span>
          </MapMarker>
        )
      })}
      {open && listed && (
        <StackList
          key={open.key}
          at={open.at}
          // The story card covers the right side on larger screens; the map's padding leaves room for it.
          width={map.getContainer().clientWidth - (map.getPadding().right ?? 0)}
          // By place in the story, not point id: that's what picking one jumps to.
          points={listed.map(({ item }) => ({ ...item.point, id: String(item.index) }))}
          label={(pt) => pt.title}
          item={(pt) => {
            const it = timeline.items[Number(pt.id)]
            return {
              icon: <PointMedia point={it.point} badge={false} className="size-full" />,
              subtitle: [
                it.time === null
                  ? DATE_UNKNOWN
                  : timeline.multiDay
                    ? formatDateTime(it.time, it.approx)
                    : formatClock(it.time, it.approx),
                timeline.chapters.length > 1 && `Chapter ${it.chapterIndex + 1}`,
              ]
                .filter(Boolean)
                .join(" · "),
            }
          }}
          isLit={(pt) => Number(pt.id) === active?.index}
          onPick={(pt) => pick(timeline.items[Number(pt.id)])}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}
