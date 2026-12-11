import type { MediaAsset, MediaKind } from "@/lib/domain/schema"

/**
 * A point has no type of its own: what it is comes from its file (a point holds at most one, see
 * `MAX_POINT_FILES`). These helpers work on a point's media list or on just its kinds (`MapPoint.mediaKinds`).
 */

type HasKind = Pick<MediaAsset, "kind">

/** Images and videos: the files that can be shown in the media viewer. */
export const isVisual = (m: HasKind) => m.kind === "image" || m.kind === "video"

/** The point's file, if it has one. */
export function pointFile<T>(media: readonly T[]): T | undefined {
  return media[0]
}

export const hasVideo = (media: readonly HasKind[]) => media.some((m) => m.kind === "video")

const NOUN: Record<MediaKind, string> = {
  image: "Photo",
  video: "Video",
  audio: "Audio clip",
  document: "Document",
}

/** What the point holds: "Photo", "Video"…, or "Note" when it has no file. */
export function mediaSummary(media: readonly (HasKind | MediaKind)[]): string {
  const file = pointFile(media)
  if (!file) return "Note"
  return NOUN[typeof file === "string" ? file : file.kind]
}
