/**
 * What the worker does to one file, with two programs: exiftool (images, PDFs) and ffmpeg (video,
 * audio, thumbnails). Nothing here talks to the app; see ./main.ts.
 *
 * - Images: every metadata block removed (EXIF, GPS, XMP, IPTC, maker notes), keeping only the
 *   orientation so photos stay upright. Pixels are untouched.
 * - Video and audio: streams copied as they are into a new file without metadata or chapters (a
 *   video's rotation is kept: it's part of the stream, not metadata). Only video and audio streams
 *   are kept, so phones' timed location tracks are dropped too.
 * - Plain text: nothing to remove.
 * - PDFs (staff only): metadata removed, but exiftool can only hide the old values, not erase them
 *   (that's why the public form doesn't take PDFs).
 *
 * Every cleaned file is read back with exiftool and refused if anything identifying is left.
 */
import { execFile } from "node:child_process"
import { stat } from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"
import { THUMBNAIL_MAX_BYTES, THUMBNAIL_MAX_SIDE } from "../src/lib/jobs/protocol"

const run = promisify(execFile)

export type Tools = { ffmpeg: string; exiftool: string }

/** A failure that trying again won't fix (a file the tools can't read, or that stays unclean). */
export class PermanentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PermanentError"
  }
}

export type FileToProcess = { kind: "image" | "video" | "audio" | "document"; mimeType: string; fileName: string }
export type Processed = { cleaned: string | null; thumbnail: string | null }

const TOOL_TIMEOUT_MS = 10 * 60 * 1000

async function tool(bin: string, args: string[]): Promise<string> {
  try {
    const { stdout } = await run(bin, args, { timeout: TOOL_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 })
    return stdout
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { stderr?: string; killed?: boolean }
    if (e.code === "ENOENT") throw new Error(`${bin} isn't installed or isn't on the PATH`)
    if (e.killed) throw new Error(`${path.basename(bin)} took too long`)
    const detail = (e.stderr ?? e.message).trim().split("\n").slice(-3).join(" ")
    throw new PermanentError(`${path.basename(bin)} failed: ${detail}`)
  }
}

/** Clean `input` into `dir`, check it, and make a thumbnail when the file has pictures. */
export async function processFile(input: string, file: FileToProcess, dir: string, tools: Tools): Promise<Processed> {
  const ext = path.extname(file.fileName)
  const cleaned = path.join(dir, `clean${ext}`)
  switch (file.kind) {
    case "image":
      await tool(tools.exiftool, ["-q", "-q", "-all=", "-tagsfromfile", "@", "-Orientation", "-o", cleaned, input])
      break
    case "video":
    case "audio":
      await tool(tools.ffmpeg, [
        ...["-v", "error", "-y", "-i", input],
        ...(file.kind === "video" ? ["-map", "0:v?", "-map", "0:a?"] : ["-map", "0:a"]),
        ...["-map_metadata", "-1", "-map_metadata:s", "-1", "-map_chapters", "-1", "-c", "copy"],
        ...["-fflags", "+bitexact", "-flags:v", "+bitexact", "-flags:a", "+bitexact"],
        ...(/\.(mp4|mov|m4a)$/i.test(ext) ? ["-movflags", "+faststart"] : []),
        cleaned,
      ])
      break
    case "document":
      if (file.mimeType !== "application/pdf") return { cleaned: null, thumbnail: null }
      await tool(tools.exiftool, ["-q", "-q", "-all:all=", "-o", cleaned, input])
      break
  }
  await assertClean(cleaned, tools)
  const thumbnail =
    file.kind === "image" || file.kind === "video" ? await makeThumbnail(cleaned, file, dir, tools) : null
  return { cleaned, thumbnail }
}

/** Tags that would say who, where, or with what device. Matched against exiftool's tag names. */
const IDENTIFYING =
  /GPS|Location|Latitude|Longitude|Artist|Author|Creator|Owner|Serial|^Make$|^Model$|LensModel|Comment|UserName|HostComputer|CameraID/i

/** Groups that describe the file on disk or are derived, not stored in it. */
const NOT_IN_FILE = new Set(["System", "File", "ExifTool", "Composite"])

/** Read the cleaned file back (including embedded streams, `-ee`); refuse it if anything identifying is left. */
export async function assertClean(file: string, tools: Tools): Promise<void> {
  const out = await tool(tools.exiftool, ["-j", "-ee", "-a", "-G1", "-n", file])
  const [tags] = JSON.parse(out) as Record<string, unknown>[]
  const left = Object.keys(tags ?? {}).filter((key) => {
    const [group, name = key] = key.split(":")
    return !NOT_IN_FILE.has(group) && IDENTIFYING.test(name)
  })
  if (left.length) throw new PermanentError(`Hidden data was left in the file: ${left.join(", ")}`)
}

/**
 * A JPEG at most THUMBNAIL_MAX_SIDE on its long side, upright (ffmpeg applies the orientation). For a
 * video, a frame one second in, or the first frame of a shorter one. Optional: when it can't be made,
 * the file is still processed, just without a thumbnail.
 */
async function makeThumbnail(input: string, file: FileToProcess, dir: string, tools: Tools): Promise<string | null> {
  const out = path.join(dir, "thumb.jpg")
  const scale = `scale=w='min(${THUMBNAIL_MAX_SIDE},iw)':h='min(${THUMBNAIL_MAX_SIDE},ih)':force_original_aspect_ratio=decrease,format=yuvj420p`
  const frame = (seek: string[]) =>
    tool(tools.ffmpeg, [
      ...["-v", "error", "-y", ...seek, "-i", input],
      ...["-frames:v", "1", "-vf", scale, "-map_metadata", "-1", "-q:v", "4", out],
    ])
  const made = async () => (await stat(out).catch(() => null))?.size ?? 0
  try {
    await frame(file.kind === "video" ? ["-ss", "1"] : [])
    if (!(await made()) && file.kind === "video") await frame([])
    const size = await made()
    return size > 0 && size <= THUMBNAIL_MAX_BYTES ? out : null
  } catch (err) {
    console.warn(`No thumbnail for ${file.fileName}: ${(err as Error).message}`)
    return null
  }
}
