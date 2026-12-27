"use client"

import type { Map as MlMap, MapMouseEvent } from "maplibre-gl"
import {
  FileTextIcon,
  HouseIcon,
  ImageIcon,
  LayoutGridIcon,
  MapPinPlusIcon,
  MicIcon,
  StickyNoteIcon,
  VideoIcon,
} from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"
import { AreaLayer } from "@/components/map/area-layer"
import { useRegisterActiveMap } from "@/components/map/active-map"
import { MapControl } from "@/components/map/map-control"
import { MapView } from "@/components/map/map-view"
import { PointsLayer } from "@/components/map/points-layer"
import type { StackItem } from "@/components/map/stack-list"
import { flyToView, homeView, saveLastView, startView } from "@/components/map/start-view"
import { flyToPlace, placesGroup } from "@/components/search/place-items"
import { PlaceMarker } from "@/components/search/place-marker"
import { SearchCombobox } from "@/components/search/search-combobox"
import { usePlaceSearch } from "@/components/search/use-place-search"
import { usePointSearch } from "@/components/search/use-point-search"
import { Button } from "@/components/ui/button"
import type { MapPoint, MediaKind } from "@/lib/domain/schema"
import type { PlaceResult } from "@/lib/geocoding/types"
import { getSettings, useSettings } from "@/lib/settings"
import { formatCaptured } from "@/lib/time"
import { cn } from "@/lib/utils"
import { useCan, useViewerRole } from "@/lib/auth/client"
import { browseHref, type BBox } from "@/lib/points/browse-filters"
import { mediaSummary } from "@/lib/points/media"
import { PointDetailPanel } from "./point-detail-panel"
import { PointMedia } from "./point-media"
import { usePointDetail } from "./use-point-detail"
import { placeLine } from "@/lib/points/place-label"

/** Approximate-area circles only mean something once you're zoomed in to street level. */
const AREA_MIN_ZOOM = 12

/** How close the map opens on a point given in the URL. */
const LINKED_POINT_ZOOM = 15

/** Keep `?point=` in the address bar in step with the open point, so it can be shared or reloaded. */
function setPointParam(id: string | null) {
  const params = new URLSearchParams(window.location.search)
  if (id) params.set("point", id)
  else params.delete("point")
  const s = params.toString()
  // The native history API: no navigation, so the page (and every point) isn't fetched again.
  window.history.replaceState(null, "", s ? `?${s}` : window.location.pathname)
}

/** The visible area as [west, south, east, north] within ±180/±90, or undefined when the whole world shows. */
function viewBox(map: MlMap): BBox | undefined {
  const b = map.getBounds()
  if (b.getEast() - b.getWest() >= 360) return undefined
  const wrap = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180
  const lat = (v: number) => Math.max(-90, Math.min(90, v))
  // After wrapping, west > east means the view crosses the antimeridian (the store handles that).
  return [wrap(b.getWest()), lat(b.getSouth()), wrap(b.getEast()), lat(b.getNorth())]
}

/** `initialPointId` (from `?point=`) opens that point when the map loads, if it's on the map. */
export function ExploreMap({ points, initialPointId }: { points: MapPoint[]; initialPointId?: string }) {
  const router = useRouter()
  const [map, setMap] = useState<MlMap | null>(null)
  const [query, setQuery] = useState("")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [nearbyIds, setNearbyIds] = useState<string[]>([])
  const [dropMode, setDropMode] = useState(false)
  // Adding points is for staff (the public can submit points later, through their own form).
  const canAdd = useCan({ point: ["create"] })
  // The public only sees points in a published story, so "public or not" is for staff.
  const staff = useViewerRole() !== null
  const settings = useSettings()
  const [place, setPlace] = useState<PlaceResult | null>(null)
  const getCenter = () => {
    const c = map?.getCenter().wrap()
    return c ? { lng: c.lng, lat: c.lat } : null
  }
  const placeSearch = usePlaceSearch(query, getCenter)
  const pointSearch = usePointSearch(query, getCenter)
  const details = usePointDetail(selectedId, points)

  const byId = useMemo(() => new Map(points.map((p) => [p.id, p])), [points])
  // Typing filters the map once the server has answered (until then, keep what's shown).
  const visible = useMemo(
    () => (pointSearch.ids ? points.filter((p) => pointSearch.ids!.has(p.id)) : points),
    [points, pointSearch.ids],
  )
  const selected = selectedId ? (byId.get(selectedId) ?? null) : null
  const index = selected ? visible.findIndex((p) => p.id === selected.id) : -1

  const coords = useMemo(() => points.map((p) => p.location), [points])
  // Called when the map is created, after the saved settings are readable.
  const [initialView] = useState(() => () => {
    const linked = initialPointId ? byId.get(initialPointId) : undefined
    return linked ? { center: linked.location, zoom: LINKED_POINT_ZOOM } : startView(getSettings(), coords)
  })
  const home = homeView(settings, coords)

  // Remember the view for "Where I left off", and let the settings menu use it ("Use current map view").
  useEffect(() => {
    if (!map) return
    const save = () => saveLastView(map)
    map.on("moveend", save)
    return () => void map.off("moveend", save)
  }, [map])
  useRegisterActiveMap(map)

  // Open the point from the URL once the map is ready (only on first load).
  const openedLinked = useRef(false)
  useEffect(() => {
    if (!map || openedLinked.current) return
    openedLinked.current = true
    if (initialPointId && byId.has(initialPointId)) select(initialPointId)
    else if (initialPointId) setPointParam(null) // not on the map (deleted, or a bad link)
  })

  function select(id: string, keepNearby = false) {
    const point = byId.get(id)
    if (!map || !point) return
    if (!keepNearby) {
      // Dots overlap when zoomed out, so also list every point stacked at that spot.
      const o = map.project(point.location)
      setNearbyIds(
        visible
          .filter((p) => {
            const q = map.project(p.location)
            return Math.abs(q.x - o.x) <= 12 && Math.abs(q.y - o.y) <= 12
          })
          .slice(0, 30)
          .map((p) => p.id),
      )
    }
    setSelectedId(id)
    setPointParam(id)
    const wide = window.matchMedia("(min-width: 768px)").matches
    map.easeTo({
      center: point.location,
      padding: { top: 0, bottom: wide ? 0 : 260, left: 0, right: wide ? 344 : 0 },
      duration: 600,
    })
  }

  function close() {
    setSelectedId(null)
    setPointParam(null)
    map?.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 400 })
  }

  function step(delta: number) {
    if (!visible.length) return
    const i = index < 0 ? 0 : (index + delta + visible.length) % visible.length
    select(visible[i].id)
  }

  function onMapClick(e: MapMouseEvent) {
    if (dropMode && canAdd) {
      setDropMode(false)
      router.push(`/points/new?lng=${e.lngLat.lng.toFixed(6)}&lat=${e.lngLat.lat.toFixed(6)}`)
      return
    }
    close()
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.target as HTMLElement).closest("input,textarea")) return
      if (e.key === "Escape") {
        setDropMode(false)
        if (selectedId) close()
      }
      if (!selectedId) return
      if (e.key === "ArrowRight") step(1)
      if (e.key === "ArrowLeft") step(-1)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  return (
    <div className="relative h-[calc(100dvh-3.5rem)] w-full">
      <MapView
        initialView={initialView}
        className="absolute inset-0"
        onReady={setMap}
        onClick={onMapClick}
        cursor={dropMode ? "crosshair" : undefined}
      >
        <MapControl>
          <button
            type="button"
            title={`Home: ${home.label}`}
            aria-label={`Home: ${home.label}`}
            onClick={() => map && flyToView(map, home.view)}
          >
            <HouseIcon className="mx-auto size-4 text-[#333]" />
          </button>
        </MapControl>
        <AreaLayer id="explore-areas" points={visible} highlightId={selectedId} minZoom={AREA_MIN_ZOOM} />
        <PointsLayer
          id="explore-points"
          points={visible}
          look={(p) => ({ filled: p.isPublic, note: p.isPublic ? undefined : "not public" })}
          litIds={[selectedId]}
          cluster
          // Hollow means there's a point here that the public can't see.
          solidWhen="all"
          onPointClick={(id) => select(id)}
          stackItem={(p) => stackItem(p, staff)}
        />
        {place && <PlaceMarker place={place} onClear={() => setPlace(null)} />}
      </MapView>

      {/* Top-left: search + counts */}
      <div className="absolute top-3 right-3 left-14 z-10 flex flex-wrap items-center gap-2 md:right-auto">
        <SearchCombobox
          value={query}
          onValueChange={setQuery}
          ariaLabel="Search points or places"
          placeholder="Search points or places"
          className="w-full max-w-sm"
          inputClassName="h-8 bg-popover/95 shadow-sm backdrop-blur"
          groups={[
            {
              label: `Points${pointSearch.total > 5 ? ` (closest 5 of ${pointSearch.total})` : ""}`,
              loading: pointSearch.loading && !pointSearch.top.length,
              empty: !pointSearch.active
                ? "Type 2+ letters to search points"
                : pointSearch.error
                  ? "Point search is unavailable right now."
                  : "No points match",
              items: pointSearch.top.map((p) => ({
                id: p.id,
                title: p.title,
                subtitle: [formatCaptured(p.capturedAt, p.timePrecision === "approximate"), placeLine(p)]
                  .filter(Boolean)
                  .join(" · "),
                icon: <PointMedia point={p} badge={false} className="size-full" />,
                onSelect: () => {
                  setQuery("")
                  select(p.id)
                },
              })),
            },
            placesGroup(placeSearch, (place) => {
              setQuery("")
              setPlace(place)
              if (map) flyToPlace(map, place)
            }),
          ]}
          footer={placeSearch.active ? placeSearch.credit : "Typing filters the points on the map."}
        />
        <span className="rounded-full border bg-popover/95 px-2.5 py-1 text-xs text-muted-foreground shadow-sm backdrop-blur">
          {pointSearch.ids ? `${pointSearch.total} of ${points.length} points` : `${points.length} points`}
          <span className="hidden sm:inline"> · Click one to see its details</span>
        </span>
        <Button
          size="xs"
          variant="outline"
          className="rounded-full bg-popover/95 shadow-sm backdrop-blur"
          title="List the points in this part of the map"
          onClick={() => map && router.push(browseHref({ q: query, tags: [], bbox: viewBox(map) }))}
        >
          <LayoutGridIcon /> List these
        </Button>
      </div>

      {/* Bottom-left: legend + drop-a-point */}
      <div className="absolute bottom-3 left-3 z-10 flex flex-col items-start gap-2">
        {canAdd && (
          <Button
            size="sm"
            variant={dropMode ? "default" : "outline"}
            className={cn(!dropMode && "bg-popover/95 shadow-sm backdrop-blur")}
            onClick={() => setDropMode((v) => !v)}
          >
            <MapPinPlusIcon />
            {dropMode ? "Click the map to place it (Esc to cancel)" : "Add a point here"}
          </Button>
        )}
        {staff && (
          <div className="flex items-center gap-3 rounded-lg border bg-popover/95 px-2.5 py-1 text-[11px] text-muted-foreground shadow-sm backdrop-blur">
            <span className="flex items-center gap-1.5">
              <i className="inline-block size-2.5 rounded-full bg-map" /> Public
            </span>
            <span
              className="flex items-center gap-1.5"
              title="Only you and other staff see it. The public sees points in a published story. A group is hollow when at least one of its points isn't public."
            >
              <i className="inline-block size-2.5 rounded-full border-[1.5px] border-map" /> Not public
            </span>
          </div>
        )}
      </div>

      {selected && (
        <PointDetailPanel
          key={selected.id}
          summary={selected}
          detail={details.detail}
          loading={details.loading}
          error={details.error}
          onRetry={details.retry}
          nearby={nearbyIds.map((id) => byId.get(id)).filter((p): p is MapPoint => !!p)}
          index={Math.max(0, index)}
          total={visible.length}
          onSelect={(id) => select(id, true)}
          onClose={close}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
          className="absolute inset-x-3 bottom-3 z-20 max-h-[55%] md:inset-x-auto md:top-3 md:right-3 md:max-h-none md:w-80"
        />
      )}
    </div>
  )
}

const KIND_ICON: Record<MediaKind, typeof ImageIcon> = {
  image: ImageIcon,
  video: VideoIcon,
  audio: MicIcon,
  document: FileTextIcon,
}

/** A point's row in the list of points sharing a spot: what it holds and, for staff, if it's public. */
function stackItem(p: MapPoint, staff: boolean): StackItem {
  const Icon = p.mediaKinds[0] ? KIND_ICON[p.mediaKinds[0]] : StickyNoteIcon
  return {
    icon: <Icon className="size-4" />,
    subtitle: mediaSummary(p.mediaKinds),
    ...(staff && { dot: { filled: p.isPublic, label: p.isPublic ? "Public" : "Not public" } }),
  }
}
