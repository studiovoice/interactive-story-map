"use client"

import {
  CalendarIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CrosshairIcon,
  GlobeOffIcon,
  MapPinIcon,
  PencilIcon,
  PlayIcon,
  XIcon,
} from "lucide-react"
import Link from "next/link"
import type { StackItem } from "@/components/map/stack-list"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import type { MapPoint, Point, PointDetail } from "@/lib/domain/schema"
import { isFuzzy, locationPrecisionLabel } from "@/lib/location"
import { mediaSummary } from "@/lib/points/media"
import { formatCaptured, formatInstant } from "@/lib/time"
import { cn } from "@/lib/utils"
import { useCan, useViewerRole } from "@/lib/auth/client"
import { AttachmentList } from "./point-media"
import { PointMediaViewer } from "./point-media-viewer"
import { canBeModerated, hiddenReason } from "@/lib/points/visibility"
import { areaLabel } from "@/lib/points/place-label"
import { ReportButton } from "@/components/reports/report-button"
import { HoldButton } from "@/components/moderation/moderation-queue"
import { ScreenButtons } from "@/components/screening/screen-buttons"

export function PointDetailPanel({
  summary,
  detail,
  loading,
  error,
  onRetry,
  nearby,
  nearbyItem,
  onSelect,
  onBackToPoint,
  onClose,
  className,
  ref,
}: {
  /** What the map already knows; shown while the details load. */
  summary: MapPoint
  detail: PointDetail | null
  loading: boolean
  error: boolean
  onRetry: () => void
  /** The points in this one's stack on the map, itself included. */
  nearby: MapPoint[]
  /** The icon and public / not public dot of a point in that list. */
  nearbyItem: (p: MapPoint) => StackItem
  onSelect: (id: string) => void
  /** Moves the map back to this point. Only passed while the point is out of view; shows the button. */
  onBackToPoint?: () => void
  onClose: () => void
  className?: string
  ref?: React.Ref<HTMLElement>
}) {
  const point = detail?.point
  const usage = detail?.usage ?? []
  /** The point, if it can be reported or taken down: not when it's already down, waiting for a decision. */
  const moderated = point && canBeModerated(point) && !point.heldAt ? point : null
  const canEditAll = useCan({ point: ["edit"] })
  const canEditMetadata = useCan({ point: ["edit-metadata"] })
  const canEdit = canEditAll || canEditMetadata
  const canModerate = useCan({ report: ["moderate"] })
  const canScreen = useCan({ point: ["screen"] })
  const staff = useViewerRole() !== null
  const inReview = canScreen && point?.status === "submitted"
  const reviewable = inReview && point.processingStatus === "ready"
  return (
    <aside
      ref={ref}
      aria-label="Point details"
      className={cn(
        "flex flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg",
        className,
      )}
    >
      <div className="flex shrink-0 items-center gap-1 border-b py-1.5 pr-1.5 pl-3">
        <Badge variant="secondary">{mediaSummary(summary.mediaKinds)}</Badge>
        <span className="flex-1" />
        {point?.heldAt && <Badge variant="destructive">Taken down</Badge>}
        {moderated && canModerate && (
          <HoldButton key={`hold-${moderated.id}`} target={{ type: "point", id: moderated.id }} iconOnly />
        )}
        {moderated && (
          <ReportButton key={`report-${moderated.id}`} target={{ type: "point", id: moderated.id }} iconOnly />
        )}
        {canEdit && (
          <Button asChild variant="ghost" size="icon-sm" aria-label="Edit point">
            <Link href={`/points/${summary.id}/edit`}>
              <PencilIcon />
            </Link>
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" aria-label="Close details" onClick={onClose}>
          <XIcon />
        </Button>
      </div>

      {nearby.length > 1 && <NearbyBar current={summary} points={nearby} item={nearbyItem} onSelect={onSelect} />}

      {staff && !summary.isPublic && (
        <div className="flex shrink-0 items-start gap-2 border-b bg-muted px-3 py-1.5 text-xs">
          <GlobeOffIcon className="mt-px size-3.5 shrink-0" aria-hidden />
          <div className="flex flex-col gap-1.5">
            <p>
              <b className="font-semibold">Not public.</b>{" "}
              {detail && <span className="text-muted-foreground">{hiddenReason(detail.point, usage)}</span>}
              {/* Without its file it can't be reviewed yet; the page says what's holding it up. */}
              {inReview && !reviewable && (
                <>
                  {" "}
                  <Link href="/admin/review/submissions" className="font-medium underline underline-offset-2">
                    See Submissions
                  </Link>
                </>
              )}
            </p>
            {/* A rejected point leaves the map, so there's nothing left to show here. */}
            {reviewable && <ScreenButtons key={summary.id} id={summary.id} onRejected={onClose} />}
          </div>
        </div>
      )}

      {/* The key starts each point fresh (scrolled to the top). Not on the whole panel, so the arrows above keep focus. */}
      <div key={summary.id} className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3">
        {point ? (
          <PointBody point={point} addedBy={detail?.addedBy} />
        ) : (
          <>
            <Skeleton className="aspect-video w-full shrink-0 rounded-md" />
            <h2 className="text-[15px] leading-tight font-semibold tracking-tight">{summary.title}</h2>
            {loading && (
              <div className="flex flex-col gap-1.5" aria-label="Loading details">
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-4/5" />
                <Skeleton className="h-3 w-3/5" />
              </div>
            )}
            {error && (
              <p className="text-xs text-muted-foreground">
                Couldn&apos;t load this point.{" "}
                <button className="underline underline-offset-2" onClick={onRetry}>
                  Try again
                </button>
              </p>
            )}
            {!loading && !error && <p className="text-xs text-muted-foreground">This point no longer exists.</p>}
          </>
        )}
      </div>
      {onBackToPoint && (
        <div className="shrink-0 border-t p-2">
          <Button variant="outline" size="sm" className="w-full" onClick={onBackToPoint}>
            <CrosshairIcon /> Back to point
          </Button>
        </div>
      )}
      {usage.map((u) => (
        <div key={u.chapterId} className="flex shrink-0 items-center gap-2 border-t bg-muted py-1.5 pr-2 pl-3">
          <div className="flex min-w-0 flex-1 flex-col">
            <small className="text-[10px] leading-tight font-medium text-muted-foreground">
              Part of a story
              {u.storyStatus === "draft" ? " (draft)" : u.storyStatus === "in_review" ? " (in review)" : ""}
            </small>
            <b className="truncate text-xs leading-snug font-semibold" title={u.storyTitle}>
              {u.storyTitle}
            </b>
            <span className="truncate text-[11px] leading-tight text-muted-foreground">
              Chapter {u.chapterIndex + 1}: {u.chapterTitle || "Untitled"}
            </span>
          </div>
          <Button asChild size="sm">
            <Link href={`/stories/${u.storyId}?at=${summary.id}&autoplay=1`}>
              <PlayIcon className="fill-current" /> Play from here
            </Link>
          </Button>
        </div>
      ))}
    </aside>
  )
}

/** Steps through the points stacked at one spot, or picks one from the full list. Wraps around at the ends. */
function NearbyBar({
  current,
  points,
  item,
  onSelect,
}: {
  current: MapPoint
  points: MapPoint[]
  item: (p: MapPoint) => StackItem
  onSelect: (id: string) => void
}) {
  const index = points.findIndex((p) => p.id === current.id)
  const step = (by: number) => onSelect(points[(index + by + points.length) % points.length].id)
  return (
    <div className="flex shrink-0 items-center gap-1 border-b p-1.5">
      <Button variant="ghost" size="icon-sm" aria-label="Previous point at this spot" onClick={() => step(-1)}>
        <ChevronLeftIcon />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="min-w-0 flex-1 text-xs tabular-nums">
            {index + 1} of {points.length} at this spot <ChevronDownIcon className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="max-h-72 w-72">
          <DropdownMenuRadioGroup value={current.id} onValueChange={onSelect}>
            {points.map((p) => {
              const { icon, dot } = item(p)
              return (
                <DropdownMenuRadioItem key={p.id} value={p.id}>
                  <span className="shrink-0 text-muted-foreground">{icon}</span>
                  <span className="min-w-0 flex-1 truncate" title={p.title}>
                    {p.title}
                  </span>
                  {dot && (
                    <span
                      role="img"
                      title={dot.label}
                      aria-label={dot.label}
                      className={cn(
                        "size-2.5 shrink-0 rounded-full",
                        dot.filled ? "bg-map" : "border-[1.5px] border-map",
                      )}
                    />
                  )}
                </DropdownMenuRadioItem>
              )
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button variant="ghost" size="icon-sm" aria-label="Next point at this spot" onClick={() => step(1)}>
        <ChevronRightIcon />
      </Button>
    </div>
  )
}

function PointBody({ point, addedBy }: { point: Point; addedBy?: string }) {
  return (
    <>
      <PointMediaViewer point={point} className="shrink-0" />
      <h2 className="text-[15px] leading-tight font-semibold tracking-tight">{point.title}</h2>
      <ul className="flex flex-col gap-1 text-xs">
        <li className="flex gap-1.5">
          <CalendarIcon className="mt-px size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span>
            <span className="sr-only">Captured: </span>
            {formatCaptured(point.capturedAt, point.timePrecision === "approximate", { weekday: true })}
          </span>
        </li>
        <li className="flex gap-1.5">
          <MapPinIcon className="mt-px size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="min-w-0">
            <span className="sr-only">Location: </span>
            {point.placeName || areaLabel(point) || "Unnamed place"}
            {point.placeName && areaLabel(point) && (
              <span className="block text-[11px] text-muted-foreground">{areaLabel(point)}</span>
            )}
            {isFuzzy(point) && (
              <span className="block text-[11px] text-muted-foreground">{locationPrecisionLabel(point)}</span>
            )}
            {/* Coordinates of an obscured point are only the shifted center; don't invite reading into them. */}
            {point.locationPrecision !== "obscured" && (
              <span className="block font-mono text-[10.5px] text-muted-foreground">
                {point.location[1].toFixed(5)}, {point.location[0].toFixed(5)}
              </span>
            )}
          </span>
        </li>
      </ul>
      {point.description && <p className="text-[12.5px] leading-relaxed">{point.description}</p>}
      {point.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {point.tags.map((t) => (
            <span key={t} className="rounded-md border px-2 py-px text-[11px] text-muted-foreground">
              {t}
            </span>
          ))}
        </div>
      )}
      <AttachmentList point={point} />
      {/* Only in responses to staff: the public could take it for the day it happened. */}
      {addedBy && (
        <p className="text-[11px] text-muted-foreground">
          Added by {addedBy} on {formatInstant(point.createdAt)}
        </p>
      )}
    </>
  )
}
