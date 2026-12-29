import type { MediaKind } from "@/lib/domain/schema"

/**
 * What the upload forms warn about a file, or before one is picked (`kind` null); null for nothing.
 * `cleansFiles`: hidden data is removed from uploaded files (see lib/jobs/config.ts). Photos are cleaned in
 * the browser either way (see lib/clean-photo.ts). Nothing blurs faces.
 */
export function uploadWarning(kind: MediaKind | null, cleansFiles: boolean): string | null {
  if (kind === "document") return null
  if (kind === "audio") {
    return cleansFiles
      ? null
      : "We don't remove hidden details from recordings yet. If yours is published, people may be able to see where it was made, even if you hide the exact spot."
  }
  if (kind === "image" || cleansFiles) {
    const file = kind === "image" ? "photo" : kind === "video" ? "video" : "photo or video"
    return `We don't blur faces yet. If your ${file} is published, anyone in it may be recognized.`
  }
  return "We don't blur faces, or remove hidden details from videos and recordings yet. If yours is published, people in it may be recognized, and others may be able to see where it was taken, even if you hide the exact spot."
}
