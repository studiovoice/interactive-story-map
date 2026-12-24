"use client"

import type { ExpressionSpecification, GeoJSONSource, MapGeoJSONFeature, PointLike as ScreenPoint } from "maplibre-gl"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import type { LngLat, MapPoint } from "@/lib/domain/schema"
import { stackByLocation } from "@/lib/geo"
import { cn } from "@/lib/utils"
import { MapLayer, type SourceOptions } from "./map-layer"
import { MapMarker } from "./map-marker"
import { useMap } from "./map-view"
import { useThemeColors } from "./use-theme-colors"

/** The fields PointsLayer needs. Full `Point`s and `MapPoint`s both fit. */
export type PointLike = Pick<MapPoint, "id" | "title" | "location" | "locationPrecision">

/** How one point is drawn. */
export type PointLook = {
  /** Solid dot (e.g. "in a story"); otherwise a hollow ring. */
  filled?: boolean
  /** Drawn at reduced opacity (context points). */
  faint?: boolean
  /** Small number on the dot, e.g. its order in a chapter. */
  num?: number | null
  /** Hover text. Defaults to the title. */
  label?: string
}

/** A row in a stack's list: a small picture and a second line, both optional. */
export type StackItem = { icon?: ReactNode; subtitle?: string }

const HIT_RADIUS = 7
/** Half the stack list's width (w-64), to keep it inside the map. */
const LIST_HALF_WIDTH = 128

/** `id` is the drawn marker's key: the point's id, or `stack:<first point's id>` for a stack. */
type Hit =
  | { kind: "point"; id: string; label: string; at: LngLat }
  | { kind: "cluster"; clusterId: number; count: number; at: LngLat }

/**
 * Many points drawn by the GPU as one GeoJSON layer (instead of one DOM element each), so a map
 * can show thousands. With `cluster`, nearby points merge into numbered bubbles when zoomed out;
 * clicking one zooms in. Points in `litIds` (selected / highlighted) are left out of the clusters and
 * drawn on top with a pulse.
 *
 * Points on (nearly) the same spot (`stackByLocation`) would hide under each other at any zoom, so
 * they're drawn as one stack: a pill with a layers icon and the count, so it can't be mistaken for a
 * point or a cluster. Clicking it lists them to pick one (`stackItem` adds a picture and a
 * second line to each row).
 *
 * `look` decides how each point is drawn. Pass a stable function (the React Compiler memoizes
 * inline ones) since a new one rebuilds the layer's data.
 */
export function PointsLayer<P extends PointLike>({
  id,
  points,
  look,
  litIds = [],
  cluster = false,
  onPointClick,
  stackItem,
}: {
  id: string
  points: P[]
  look?: (p: P) => PointLook
  litIds?: (string | null | undefined)[]
  cluster?: boolean
  /** Without it, points are display-only and clicks fall through to the map. */
  onPointClick?: (id: string) => void
  /** Extra details for a point's row in a stack's list. */
  stackItem?: (p: P) => StackItem
}) {
  const { map, interceptClick, styleKey } = useMap()
  const colors = useThemeColors()
  const [hover, setHover] = useState<Hit | null>(null)
  /** The stack whose list is open. */
  const [openStack, setOpenStack] = useState<{ key: string; at: LngLat } | null>(null)

  const stacks = useMemo(() => stackByLocation(points), [points])
  // Lit stacks (holding a selected / highlighted point) are drawn only by the lit layer. Kept in the
  // main data, they'd still be merged into a cluster when zoomed out: counted and drawn again beside it.
  const litKey = litIds.filter(Boolean).join(",")
  const { data, litData, members } = useMemo(() => {
    const lit = new Set(litKey.split(","))
    const members = new Map<string, P[]>()
    const features = stacks.map((stack) => {
      const first = stack[0]
      const looks = stack.map((p) => look?.(p) ?? {})
      const key = stack.length === 1 ? first.id : `stack:${first.id}`
      members.set(key, stack)
      const feature = {
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: first.location },
        properties: {
          id: key,
          count: stack.length,
          label: stack.length === 1 ? (looks[0].label ?? first.title) : `${stack.length} points here`,
          filled: looks.some((l) => !!l.filled),
          faint: looks.every((l) => !!l.faint),
          fuzzy: stack.some((p) => p.locationPrecision !== "exact"),
          // A stack shows how many points it holds; their order in a chapter is in its list.
          num: stack.length > 1 ? String(stack.length) : looks[0].num ? String(looks[0].num) : "",
          // Higher draws on top.
          sort: Math.max(...looks.map((l) => (l.faint ? 0 : l.filled ? 2 : 1))),
        },
      }
      return { feature, lit: stack.some((p) => lit.has(p.id)) }
    })
    const collection = (wantLit: boolean) => ({
      type: "FeatureCollection" as const,
      features: features.filter((f) => f.lit === wantLit).map((f) => f.feature),
    })
    return { data: collection(false), litData: collection(true), members }
  }, [stacks, look, litKey])

  const [source] = useState<SourceOptions | undefined>(() =>
    cluster
      ? {
          cluster: true,
          clusterRadius: 30,
          // From zoom 15 every point is shown on its own.
          clusterMaxZoom: 14,
          // Two overlapping points stay as two dots; it takes three to make a bubble.
          clusterMinPoints: 3,
          clusterProperties: {
            // How many markers in the cluster are "filled" (in a story), to colour the bubble.
            filled: ["+", ["case", ["get", "filled"], 1, 0]],
            // Points, not markers: a stack counts each of its points.
            points: ["+", ["get", "count"]],
          },
        }
      : undefined,
  )

  const L = {
    cluster: `${id}-cluster`,
    count: `${id}-cluster-count`,
    ring: `${id}-fuzzy-ring`,
    dot: `${id}-dot`,
    num: `${id}-num`,
    stack: `${id}-stack`,
    litDot: `${id}-lit-dot`,
    litNum: `${id}-lit-num`,
    litStack: `${id}-lit-stack`,
  }
  const hoverId = hover?.kind === "point" ? hover.id : ""

  // Hit testing, hover and clicks. Refs keep the handlers current without re-subscribing.
  const onPointClickRef = useRef(onPointClick)
  const membersRef = useRef(members)
  useEffect(() => {
    onPointClickRef.current = onPointClick
    membersRef.current = members
  })

  useEffect(() => {
    const canvas = map.getCanvas()
    let prevCursor: string | null = null

    function hitTest(at: { x: number; y: number }): Hit | null {
      const layers = [L.litDot, L.dot, L.cluster].filter((l) => map.getLayer(l))
      if (!layers.length) return null
      const box: [ScreenPoint, ScreenPoint] = [
        [at.x - HIT_RADIUS, at.y - HIT_RADIUS],
        [at.x + HIT_RADIUS, at.y + HIT_RADIUS],
      ]
      let best: MapGeoJSONFeature | null = null
      let bestD = Infinity
      for (const f of map.queryRenderedFeatures(box, { layers })) {
        if (f.geometry.type !== "Point") continue
        const p = map.project(f.geometry.coordinates as LngLat)
        // Lit points win ties, they're drawn on top.
        const d = Math.hypot(p.x - at.x, p.y - at.y) - (f.layer.id === L.litDot ? 2 : 0)
        if (d < bestD) [best, bestD] = [f, d]
      }
      if (!best || best.geometry.type !== "Point") return null
      const coords = best.geometry.coordinates as LngLat
      const props = best.properties
      if (props.cluster) return { kind: "cluster", clusterId: props.cluster_id, count: props.points, at: coords }
      return { kind: "point", id: props.id, label: props.label, at: coords }
    }

    const interactive = (h: Hit | null) => !!h && (h.kind === "cluster" || !!onPointClickRef.current)

    function onMove(e: { point: { x: number; y: number } }) {
      const h = hitTest(e.point)
      setHover((cur) =>
        cur?.kind === h?.kind &&
        (cur?.kind === "point" ? cur.id : cur?.clusterId) === (h?.kind === "point" ? h.id : h?.clusterId)
          ? cur
          : h,
      )
      if (interactive(h)) {
        if (prevCursor === null) prevCursor = canvas.style.cursor
        canvas.style.cursor = "pointer"
      } else if (prevCursor !== null) {
        canvas.style.cursor = prevCursor
        prevCursor = null
      }
    }
    const clear = () => setHover(null)
    // The open list stays where it was put; moving the map closes it.
    const closeList = () => setOpenStack(null)

    const unintercept = interceptClick((e) => {
      closeList()
      const h = hitTest(e.point)
      if (!h || !interactive(h)) return false
      const stack = h.kind === "point" ? membersRef.current.get(h.id) : undefined
      if (h.kind === "point" && stack && stack.length > 1) {
        setHover(null)
        setOpenStack({ key: h.id, at: h.at })
      } else if (h.kind === "cluster") {
        const src = map.getSource(id) as GeoJSONSource | undefined
        src
          ?.getClusterExpansionZoom(h.clusterId)
          .then((zoom) => map.easeTo({ center: h.at, zoom: Math.min(zoom, 18), duration: 500 }))
          .catch(() => {})
      } else {
        setHover(null)
        onPointClickRef.current?.(h.id)
      }
      return true
    })

    map.on("mousemove", onMove)
    map.on("movestart", clear)
    map.on("movestart", closeList)
    canvas.addEventListener("mouseleave", clear)
    return () => {
      unintercept()
      map.off("mousemove", onMove)
      map.off("movestart", clear)
      map.off("movestart", closeList)
      canvas.removeEventListener("mouseleave", clear)
      if (prevCursor !== null) canvas.style.cursor = prevCursor
    }
    // Layer ids derive from `id`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, id, interceptClick])

  const notCluster: ExpressionSpecification = ["!", ["has", "point_count"]]
  const hasNum: ExpressionSpecification = ["!=", ["get", "num"], ""]
  const isStack: ExpressionSpecification = [">", ["get", "count"], 1]
  const tooltip = hover && map.project(hover.at)
  const listed = openStack && members.get(openStack.key)
  const lit = new Set(litKey.split(","))

  const dotColor: ExpressionSpecification = [
    "case",
    ["all", ["get", "filled"], ["!", ["get", "fuzzy"]]],
    colors.primary,
    colors.background,
  ]
  const dotStroke: ExpressionSpecification = [
    "case",
    ["get", "filled"],
    ["case", ["get", "fuzzy"], colors.primary, colors.background],
    colors.foreground,
  ]
  const litColor: ExpressionSpecification = ["case", ["get", "fuzzy"], colors.background, colors.primary]
  const litStroke: ExpressionSpecification = ["case", ["get", "fuzzy"], colors.primary, colors.background]
  const pill = {
    plain: `${id}-pill-plain`,
    filled: `${id}-pill-filled`,
    outlined: `${id}-pill-outlined`,
  }
  /** A stack's pill, drawn like its points would be: a filled pill only when it's a solid dot too. */
  const stackLayout = (image: ExpressionSpecification) => ({
    "icon-image": image,
    "icon-text-fit": "width" as const,
    "icon-text-fit-padding": [0, 2, 0, 1] as [number, number, number, number],
    "icon-allow-overlap": true,
    "icon-ignore-placement": true,
    "text-field": ["get", "num"] as ExpressionSpecification,
    "text-font": ["Noto Sans Bold"],
    "text-size": 11,
    // Moves the count right of centre, so the whole pill (icon on the left) is centred on the spot.
    "text-offset": [0.5, 0] as [number, number],
    "text-allow-overlap": true,
    "text-ignore-placement": true,
    "symbol-sort-key": ["get", "sort"] as ExpressionSpecification,
  })

  // The pill images, redrawn on theme change and re-added when the basemap style is swapped.
  useEffect(() => {
    if (!styleKey) return
    const ratio = Math.max(2, Math.ceil(window.devicePixelRatio || 1))
    const looks: [string, string, string, string][] = [
      [pill.plain, colors.background, colors.foreground, colors.foreground],
      [pill.filled, colors.primary, colors.background, colors.primaryForeground],
      [pill.outlined, colors.background, colors.primary, colors.foreground],
    ]
    for (const [name, fill, stroke, ink] of looks) {
      const img = pillImage(fill, stroke, ink, ratio)
      if (!img) continue
      // A placeholder may be there already if the layer asked for the image before it was drawn.
      if (map.hasImage(name)) map.removeImage(name)
      map.addImage(name, img.data, img.options)
    }
    // Image names derive from `id`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, id, styleKey, colors])

  return (
    <>
      <MapLayer
        id={id}
        data={data}
        source={source}
        layers={[
          {
            id: L.cluster,
            type: "circle",
            filter: ["has", "point_count"],
            paint: {
              "circle-radius": ["step", ["get", "points"], 13, 10, 16, 50, 19, 200, 23],
              "circle-color": ["case", [">", ["get", "filled"], 0], colors.primary, colors.background],
              "circle-opacity": 0.92,
              "circle-stroke-color": ["case", [">", ["get", "filled"], 0], colors.background, colors.foreground],
              "circle-stroke-width": 2,
            },
          },
          {
            id: L.count,
            type: "symbol",
            filter: ["has", "point_count"],
            layout: {
              "text-field": ["number-format", ["get", "points"], {}],
              "text-font": ["Noto Sans Bold"],
              "text-size": 11,
              "text-allow-overlap": true,
              "text-ignore-placement": true,
            },
            paint: {
              "text-color": ["case", [">", ["get", "filled"], 0], colors.primaryForeground, colors.foreground],
            },
          },
          {
            // Approximate / hidden locations get a soft outer ring. Not stacks: the ring would cut through the pill.
            id: L.ring,
            type: "circle",
            filter: ["all", notCluster, ["get", "fuzzy"], ["!", isStack]],
            layout: { "circle-sort-key": ["get", "sort"] },
            paint: {
              "circle-radius": 10.5,
              "circle-opacity": 0,
              "circle-stroke-width": 1.25,
              "circle-stroke-color": ["case", ["get", "filled"], colors.primary, colors.foreground],
              "circle-stroke-opacity": ["case", ["get", "faint"], 0.25, 0.55],
            },
          },
          {
            id: L.dot,
            type: "circle",
            filter: notCluster,
            layout: { "circle-sort-key": ["get", "sort"] },
            paint: {
              // A stack's dot is invisible, under its pill: it's only there for hover and clicks.
              "circle-radius": [
                "+",
                ["case", isStack, 12, hasNum, 8.5, 6.5],
                ["case", ["==", ["get", "id"], hoverId], 2, 0],
              ],
              "circle-color": dotColor,
              "circle-opacity": ["case", isStack, 0, ["get", "faint"], 0.45, ["get", "filled"], 1, 0.85],
              "circle-stroke-color": dotStroke,
              "circle-stroke-width": ["case", ["get", "filled"], 2, 1.5],
              "circle-stroke-opacity": ["case", isStack, 0, ["get", "faint"], 0.45, 1],
            },
          },
          {
            id: L.num,
            type: "symbol",
            filter: ["all", notCluster, hasNum, ["!", isStack]],
            layout: {
              "text-field": ["get", "num"],
              "text-font": ["Noto Sans Bold"],
              "text-size": 9,
              "text-allow-overlap": true,
              "text-ignore-placement": true,
            },
            paint: {
              // Light text on a filled dot.
              "text-color": [
                "case",
                ["all", ["get", "filled"], ["!", ["get", "fuzzy"]]],
                colors.primaryForeground,
                colors.foreground,
              ],
              "text-opacity": ["case", ["get", "faint"], 0.6, 1],
            },
          },
          {
            id: L.stack,
            type: "symbol",
            filter: ["all", notCluster, isStack],
            layout: stackLayout([
              "case",
              ["all", ["get", "filled"], ["!", ["get", "fuzzy"]]],
              pill.filled,
              ["get", "filled"],
              pill.outlined,
              pill.plain,
            ]),
            paint: {
              "icon-opacity": ["case", ["get", "faint"], 0.45, 1],
              "text-color": [
                "case",
                ["all", ["get", "filled"], ["!", ["get", "fuzzy"]]],
                colors.primaryForeground,
                colors.foreground,
              ],
              "text-opacity": ["case", ["get", "faint"], 0.6, 1],
            },
          },
        ]}
      />
      <MapLayer
        id={`${id}-lit`}
        data={litData}
        layers={[
          {
            id: L.litDot,
            type: "circle",
            paint: {
              "circle-radius": ["case", isStack, 12, hasNum, 9.5, 8.5],
              "circle-color": litColor,
              "circle-opacity": ["case", isStack, 0, 1],
              "circle-stroke-color": litStroke,
              "circle-stroke-width": 2.5,
              "circle-stroke-opacity": ["case", isStack, 0, 1],
            },
          },
          {
            id: L.litNum,
            type: "symbol",
            filter: ["all", hasNum, ["!", isStack]],
            layout: {
              "text-field": ["get", "num"],
              "text-font": ["Noto Sans Bold"],
              "text-size": 10,
              "text-allow-overlap": true,
              "text-ignore-placement": true,
            },
            paint: { "text-color": ["case", ["get", "fuzzy"], colors.foreground, colors.primaryForeground] },
          },
          {
            id: L.litStack,
            type: "symbol",
            filter: isStack,
            layout: stackLayout(["case", ["get", "fuzzy"], pill.outlined, pill.filled]),
            paint: { "text-color": ["case", ["get", "fuzzy"], colors.foreground, colors.primaryForeground] },
          },
        ]}
      />
      {/* The selected point's pulse is a CSS animation on a tiny HTML overlay, so the map doesn't redraw every frame. */}
      {litData.features.map((f) => (
        <MapMarker key={f.properties.id} lngLat={f.geometry.coordinates} className="pt-pulse">
          <i />
        </MapMarker>
      ))}
      {/* No tooltip on a stack whose list is open: the list already says what's there. */}
      {hover && tooltip && !(hover.kind === "point" && hover.id === openStack?.key) && (
        <div
          role="tooltip"
          className="pointer-events-none absolute z-[5] max-w-56 -translate-x-1/2 -translate-y-full truncate rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm"
          style={{ left: tooltip.x, top: tooltip.y - 14 }}
        >
          {hover.kind === "cluster"
            ? `${hover.count} points · click to zoom in`
            : (members.get(hover.id)?.length ?? 1) > 1 && onPointClick
              ? `${hover.label} · click to see them`
              : hover.label}
        </div>
      )}
      {openStack && listed && (
        <StackList
          at={map.project(openStack.at)}
          width={map.getContainer().clientWidth}
          points={listed}
          label={(p) => look?.(p).label ?? p.title}
          item={stackItem}
          isLit={(p) => lit.has(p.id)}
          onPick={(p) => {
            setOpenStack(null)
            onPointClick?.(p.id)
          }}
          onClose={() => setOpenStack(null)}
        />
      )}
    </>
  )
}

/** Lucide's "layers" icon, on a 24px grid. */
const LAYERS_ICON = [
  "m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z",
  "M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12",
  "M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17",
]

/**
 * A stack's pill, in CSS pixels: 36 × 20 with the icon at the left (x 6–17). Only x 19–25 stretches
 * (straight edges, no icon), and the count goes in x 19–29, so MapLibre widens the pill to fit it.
 */
function pillImage(fill: string, stroke: string, ink: string, ratio: number) {
  const [w, h] = [36, 20]
  const canvas = document.createElement("canvas")
  canvas.width = w * ratio
  canvas.height = h * ratio
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  ctx.scale(ratio, ratio)
  ctx.beginPath()
  ctx.roundRect(1, 1, w - 2, h - 2, (h - 2) / 2)
  ctx.fillStyle = fill
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = stroke
  ctx.stroke()
  ctx.translate(6, 4.5)
  ctx.scale(11 / 24, 11 / 24)
  ctx.lineWidth = 2.6
  ctx.lineCap = "round"
  ctx.lineJoin = "round"
  ctx.strokeStyle = ink
  for (const d of LAYERS_ICON) ctx.stroke(new Path2D(d))
  return {
    data: ctx.getImageData(0, 0, canvas.width, canvas.height),
    options: {
      pixelRatio: ratio,
      stretchX: [[19 * ratio, 25 * ratio]] as [number, number][],
      content: [19 * ratio, 2 * ratio, 29 * ratio, 18 * ratio] as [number, number, number, number],
    },
  }
}

/** The points of a stack, to pick one. Above the dot, or below it near the top of the map. */
function StackList<P extends PointLike>({
  at,
  width,
  points,
  label,
  item,
  isLit,
  onPick,
  onClose,
}: {
  at: { x: number; y: number }
  width: number
  points: P[]
  label: (p: P) => string
  item?: (p: P) => StackItem
  isLit: (p: P) => boolean
  onPick: (p: P) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector("button")?.focus({ preventScroll: true })
  }, [])
  const below = at.y < 220
  const left = Math.min(Math.max(at.x, LIST_HALF_WIDTH + 8), Math.max(width - LIST_HALF_WIDTH - 8, LIST_HALF_WIDTH + 8))
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`${points.length} points at this spot`}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return
        e.stopPropagation()
        onClose()
      }}
      className={cn(
        "absolute z-[6] flex max-h-64 w-64 -translate-x-1/2 flex-col overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg",
        !below && "-translate-y-full",
      )}
      style={{ left, top: below ? at.y + 16 : at.y - 16 }}
    >
      <div className="border-b px-3 py-1.5 text-xs font-medium text-muted-foreground">
        {points.length} points at this spot
      </div>
      <ul className="overflow-y-auto p-1">
        {points.map((p) => {
          const extra = item?.(p)
          return (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onPick(p)}
                aria-current={isLit(p) || undefined}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted aria-[current]:bg-primary/10"
              >
                {extra?.icon && (
                  <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-[5px] bg-muted text-muted-foreground">
                    {extra.icon}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{label(p)}</span>
                  {extra?.subtitle && (
                    <span className="block truncate text-xs text-muted-foreground">{extra.subtitle}</span>
                  )}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
