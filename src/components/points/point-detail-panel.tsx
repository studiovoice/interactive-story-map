"use client"

import { CalendarIcon, CrosshairIcon, GlobeOffIcon, MapPinIcon, PencilIcon, PlayIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
  /** Other points stacked at the same spot on screen (including this one). */
  nearby: MapPoint[]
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
        {moderated && canModerate && <HoldButton target={{ type: "point", id: moderated.id }} iconOnly />}
        {moderated && <ReportButton target={{ type: "point", id: moderated.id }} iconOnly />}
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
            {reviewable && <ScreenButtons id={summary.id} onRejected={onClose} />}
          </div>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3">
        {nearby.length > 1 && (
          <div>
            <p className="mb-1 text-[11px] font-medium text-muted-foreground">{nearby.length} points at this spot</p>
            <div className="flex flex-wrap gap-1">
              {nearby.map((p) => (
                <button
                  key={p.id}
                  title={p.title}
                  aria-current={p.id === summary.id || undefined}
                  onClick={() => onSelect(p.id)}
                  className={cn(
                    "max-w-36 truncate rounded-md border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground",
                    p.id === summary.id &&
                      "border-primary bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground",
                  )}
                >
                  {p.title}
                </button>
              ))}
            </div>
          </div>
        )}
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
