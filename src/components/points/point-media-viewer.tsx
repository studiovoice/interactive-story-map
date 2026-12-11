"use client"

import { MicIcon } from "lucide-react"
import type { Point } from "@/lib/domain/schema"
import { pointFile } from "@/lib/points/media"
import { mediaUrl } from "@/lib/storage/client"
import { cn } from "@/lib/utils"
import { formatDurationSec, PointMedia } from "./point-media"

/**
 * The point's file, to look at or play: an image or a video on a dark stage, or an audio player
 * under the point's placeholder. A document is linked separately (`AttachmentList`), and a point
 * without a viewable file shows its cover placeholder.
 */
export function PointMediaViewer({ point, className }: { point: Point; className?: string }) {
  const file = pointFile(point.media)
  const url = file ? mediaUrl(file) : null

  if (file && url && (file.kind === "image" || file.kind === "video")) {
    return (
      <div className={cn("relative aspect-video w-full shrink-0 overflow-hidden rounded-md bg-black", className)}>
        {file.kind === "video" ? (
          // key: a new element per file, so switching points stops the previous video.
          <video key={file.id} src={url} controls className="size-full object-contain" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- arbitrary external URLs
          <img key={file.id} src={url} alt={point.title} className="size-full object-contain" />
        )}
      </div>
    )
  }

  const duration = file?.kind === "audio" ? formatDurationSec(file.durationSec) : null
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <PointMedia point={point} className="aspect-video w-full shrink-0 rounded-md" />
      {file?.kind === "audio" && url && (
        <div className="flex flex-col gap-1 rounded-md border px-2 py-1.5">
          <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <MicIcon className="size-3 shrink-0" />
            Audio clip{duration && ` · ${duration}`}
          </span>
          <audio key={file.id} src={url} controls preload="metadata" className="h-8 w-full" />
        </div>
      )}
    </div>
  )
}
