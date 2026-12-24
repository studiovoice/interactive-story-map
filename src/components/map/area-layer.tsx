"use client"

import type { ExpressionSpecification } from "maplibre-gl"
import { useMemo } from "react"
import type { Point } from "@/lib/domain/schema"
import { areaFeatures } from "@/lib/location"
import { useSettings } from "@/lib/settings"
import { MapLayer } from "./map-layer"
import { useThemeColors } from "./use-theme-colors"

/**
 * Soft circles for points whose location is approximate or hidden for privacy. The highlighted
 * point's area always shows, since its dot alone looks exact; the others only with the "Show all
 * approximate areas" setting.
 */
export function AreaLayer({
  id,
  points,
  highlightId,
  alwaysShow = false,
  minZoom,
}: {
  id: string
  points: Pick<Point, "id" | "location" | "locationPrecision" | "locationRadiusM">[]
  highlightId?: string | null
  /** Ignore the "Show all approximate areas" setting (e.g. while editing a point's area). */
  alwaysShow?: boolean
  /** Hide the areas, except the highlighted one, when zoomed out further than this. */
  minZoom?: number
}) {
  const { showApproxAreas } = useSettings()
  const colors = useThemeColors()
  const visible = alwaysShow || showApproxAreas
  const hl = highlightId ?? ""
  // While all areas show, the highlight is only a paint change; don't rebuild every circle for it.
  const only = visible ? null : hl
  const data = useMemo(() => areaFeatures(only === null ? points : points.filter((p) => p.id === only)), [points, only])
  const isHl: ExpressionSpecification = ["==", ["get", "id"], hl]
  /** `highlighted` for the highlighted area at any zoom, `others` for the rest from `minZoom`. */
  const opacity = (highlighted: number, others: ExpressionSpecification | number): ExpressionSpecification => {
    const all: ExpressionSpecification = ["case", isHl, highlighted, others]
    return minZoom === undefined ? all : ["step", ["zoom"], ["case", isHl, highlighted, 0], minZoom, all]
  }
  return (
    <MapLayer
      id={id}
      data={data}
      layers={[
        {
          id: `${id}-fill`,
          type: "fill",
          paint: {
            "fill-color": colors.primary,
            "fill-opacity": opacity(0.18, ["case", ["get", "obscured"], 0.1, 0.06]),
          },
        },
        {
          id: `${id}-outline`,
          type: "line",
          paint: {
            "line-color": colors.primary,
            "line-width": ["case", isHl, 2, 1.25],
            "line-opacity": opacity(0.55, 0.55),
            "line-dasharray": [2, 2],
          },
        },
      ]}
    />
  )
}
