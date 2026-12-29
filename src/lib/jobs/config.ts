import "server-only"

/**
 * MEDIA_PROCESSING=off (for a prototype with test data): submissions don't wait for their files to be
 * processed, and the public is served files as uploaded, hidden data (GPS, camera, names) included.
 * Photos sent by the public are the exception: the browser cleans them before upload (lib/clean-photo.ts).
 * Jobs are still queued, so turning it back on with a worker running processes the backlog.
 * Anything else, or unset, means on.
 */
export function mediaProcessingEnabled(): boolean {
  return process.env.MEDIA_PROCESSING?.trim().toLowerCase() !== "off"
}
