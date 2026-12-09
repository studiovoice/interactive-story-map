/**
 * The processing worker: removes hidden data (GPS, camera, names) from uploaded files and makes
 * thumbnails, so a submission can be screened. It runs anywhere that can reach the app; it needs no
 * database or bucket credentials (see src/lib/jobs/protocol.ts).
 *
 *   WORKER_SECRET=… WORKER_APP_URL=http://localhost:3000 pnpm worker          # keep polling
 *   WORKER_SECRET=… WORKER_APP_URL=http://localhost:3000 pnpm worker --once   # empty the queue, then exit
 *
 * Needs ffmpeg and exiftool on the PATH (or FFMPEG_PATH / EXIFTOOL_PATH). worker/Dockerfile packages
 * them. Stop with Ctrl-C: the current file is finished first.
 */
import { createWriteStream, openAsBlob } from "node:fs"
import { mkdtemp, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { ReadableStream } from "node:stream/web"
import {
  mediaJobSchema,
  uploadsResponseSchema,
  workerPaths,
  type CompleteRequest,
  type FailRequest,
  type MediaJob,
  type UploadsRequest,
} from "../src/lib/jobs/protocol"
import { PermanentError, processFile, type Tools } from "./process"

const APP_URL = process.env.WORKER_APP_URL ?? "http://localhost:3000"
const SECRET = process.env.WORKER_SECRET
const POLL_MS = Number(process.env.WORKER_POLL_SECONDS ?? 10) * 1000
const tools: Tools = { ffmpeg: process.env.FFMPEG_PATH ?? "ffmpeg", exiftool: process.env.EXIFTOOL_PATH ?? "exiftool" }

/** The app said to drop this job: 409 (lease lost) or 410 (file gone). */
class DropJob extends Error {}

let stopping = false

async function api(pathname: string, body?: unknown): Promise<Response> {
  const res = await fetch(new URL(pathname, APP_URL), {
    method: "POST",
    headers: { Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(60_000),
  })
  if (res.status === 409 || res.status === 410) throw new DropJob(((await res.json()) as { error: string }).error)
  if (!res.ok) throw new Error(`${pathname} answered ${res.status}: ${await res.text()}`)
  return res
}

async function download(url: string, to: string) {
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(`Download answered ${res.status}`)
  await pipeline(Readable.fromWeb(res.body as ReadableStream), createWriteStream(to))
}

async function upload(put: { url: string; method: "PUT"; headers: Record<string, string> }, file: string) {
  const res = await fetch(put.url, { method: put.method, headers: put.headers, body: await openAsBlob(file) })
  if (!res.ok) throw new Error(`Upload answered ${res.status}: ${await res.text()}`)
}

async function runJob({ job, file }: MediaJob) {
  const dir = await mkdtemp(path.join(tmpdir(), "story-map-worker-"))
  try {
    const input = path.join(dir, `original${path.extname(file.fileName)}`)
    await download(file.downloadUrl, input)
    const { cleaned, thumbnail } = await processFile(input, file, dir, tools)
    const sizes: UploadsRequest = { token: job.token }
    if (cleaned) sizes.file = { size: (await stat(cleaned)).size }
    if (thumbnail) sizes.thumbnail = { size: (await stat(thumbnail)).size }
    if (cleaned || thumbnail) {
      const puts = uploadsResponseSchema.parse(await (await api(workerPaths.uploads(job.id), sizes)).json())
      if (cleaned && puts.file) await upload(puts.file, cleaned)
      if (thumbnail && puts.thumbnail) await upload(puts.thumbnail, thumbnail)
    }
    const done: CompleteRequest = { token: job.token, cleaned: !!cleaned, thumbnail: !!thumbnail }
    await api(workerPaths.complete(job.id), done)
    console.log(`✓ ${file.mediaId} (${file.kind}${thumbnail ? ", thumbnail" : ""})`)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function main() {
  if (!SECRET) throw new Error("Set WORKER_SECRET (the same value as the app's)")
  const once = process.argv.includes("--once")
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      if (stopping) process.exit(1)
      stopping = true
      console.log("Stopping after the current file (press again to quit now)")
    })
  }
  console.log(`Worker polling ${APP_URL}${once ? " until the queue is empty" : ""}`)

  while (!stopping) {
    let claimed: MediaJob | null = null
    try {
      const res = await api(workerPaths.claim)
      claimed = res.status === 204 ? null : mediaJobSchema.parse(await res.json())
    } catch (err) {
      console.error(`Couldn't reach the app: ${(err as Error).message}`)
    }
    if (!claimed) {
      if (once) break
      await new Promise((r) => setTimeout(r, POLL_MS))
      continue
    }
    try {
      await runJob(claimed)
    } catch (err) {
      if (err instanceof DropJob) {
        console.log(`– ${claimed.file.mediaId}: ${err.message}`)
        continue
      }
      const message = (err as Error).message
      console.error(`✗ ${claimed.file.mediaId}: ${message}`)
      const failure: FailRequest = { token: claimed.job.token, error: message, retry: !(err instanceof PermanentError) }
      await api(workerPaths.fail(claimed.job.id), failure).catch((e: Error) => console.error(e.message))
    }
  }
}

main().catch((err: Error) => {
  console.error(err.message)
  process.exit(1)
})
