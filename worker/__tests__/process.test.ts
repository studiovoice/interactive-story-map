import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { assertClean, PermanentError, processFile, type Tools } from "../process"

// Runs the real tools on real files. Skipped where ffmpeg or exiftool isn't installed.
const tools: Tools = { ffmpeg: "ffmpeg", exiftool: "exiftool" }
const has = (bin: string, arg: string) => {
  try {
    execFileSync(bin, [arg], { stdio: "ignore" })
    return true
  } catch {
    return false
  }
}
const available = has("ffmpeg", "-version") && has("exiftool", "-ver")

describe.skipIf(!available)("processFile (ffmpeg + exiftool)", () => {
  let dir: string
  const ffmpeg = (...args: string[]) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args])
  const exif = (file: string, ...args: string[]) =>
    execFileSync("exiftool", ["-q", "-overwrite_original", ...args, file])
  const tags = (file: string) =>
    (JSON.parse(execFileSync("exiftool", ["-j", "-ee", "-G1", "-n", file]).toString()) as Record<string, unknown>[])[0]
  const size = (file: string) =>
    execFileSync("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v",
      "-show_entries",
      "stream=width,height",
      "-of",
      "csv=p=0",
      file,
    ])
      .toString()
      .trim()
  const GPS = ["-GPSLatitude=40.7", "-GPSLatitudeRef=N", "-GPSLongitude=73.9", "-GPSLongitudeRef=W"]
  const out = (name: string) => {
    const d = path.join(dir, name)
    execFileSync("mkdir", ["-p", d])
    return d
  }

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "worker-test-"))
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it("removes GPS, names and the camera from a photo, keeps it upright, and makes a thumbnail", async () => {
    const photo = path.join(dir, "photo.jpg")
    ffmpeg("-f", "lavfi", "-i", "testsrc=size=1200x800", "-frames:v", "1", photo)
    exif(photo, ...GPS, "-Artist=Jane Doe", "-Make=Apple", "-Model=iPhone 15", "-SerialNumber=123", "-Orientation#=6")

    const res = await processFile(
      photo,
      { kind: "image", mimeType: "image/jpeg", fileName: "image.jpg" },
      out("jpg"),
      tools,
    )
    const left = tags(res.cleaned!)
    expect(Object.keys(left).filter((k) => /GPS|Artist|Make|Model|Serial/.test(k))).toEqual([])
    expect(left["IFD0:Orientation"]).toBe(6)
    // Rotated a quarter turn, and no bigger than 640 on the long side.
    expect(size(res.thumbnail!)).toBe("427,640")
  })

  it("cleans PNG and GIF images too", async () => {
    for (const [ext, mime] of [
      ["png", "image/png"],
      ["gif", "image/gif"],
    ]) {
      const file = path.join(dir, `pic.${ext}`)
      ffmpeg("-f", "lavfi", "-i", "testsrc=size=320x240", "-frames:v", "1", file)
      exif(file, ...GPS, "-Artist=Jane Doe")
      const res = await processFile(file, { kind: "image", mimeType: mime, fileName: `image.${ext}` }, out(ext), tools)
      expect(
        Object.keys(tags(res.cleaned!)).filter((k) => /GPS|Artist/.test(k)),
        ext,
      ).toEqual([])
      expect(res.thumbnail, ext).toBeTruthy()
    }
  })

  it("removes a video's location and dates but keeps its rotation", async () => {
    const plain = path.join(dir, "plain.mov")
    const video = path.join(dir, "video.mov")
    ffmpeg(
      ...["-f", "lavfi", "-i", "testsrc=size=640x360:rate=25", "-f", "lavfi", "-i", "sine", "-t", "2"],
      ...["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", plain],
    )
    ffmpeg("-display_rotation", "90", "-i", plain, "-c", "copy", video)
    exif(video, "-GPSCoordinates=40.7, -73.9", "-Keys:GPSCoordinates=40.7, -73.9", "-Artist=Jane Doe")
    expect(Object.keys(tags(video)).some((k) => k.includes("GPS"))).toBe(true)

    const res = await processFile(
      video,
      { kind: "video", mimeType: "video/quicktime", fileName: "video.mov" },
      out("mov"),
      tools,
    )
    const left = tags(res.cleaned!)
    expect(Object.keys(left).filter((k) => /GPS|Artist|Location/.test(k))).toEqual([])
    expect(left["Composite:Rotation"]).toBe(270)
    // A 2-second video: the frame comes from one second in, upright.
    expect(size(res.thumbnail!)).toBe("360,640")
  })

  it("strips audio tags and makes no thumbnail", async () => {
    const song = path.join(dir, "song.mp3")
    ffmpeg(
      "-f",
      "lavfi",
      "-i",
      "sine",
      "-t",
      "1",
      "-metadata",
      "artist=Jane Doe",
      "-metadata",
      "comment=+40.7-073.9/",
      song,
    )
    const res = await processFile(
      song,
      { kind: "audio", mimeType: "audio/mpeg", fileName: "audio.mp3" },
      out("mp3"),
      tools,
    )
    expect(Object.keys(tags(res.cleaned!)).filter((k) => /Artist|Comment/.test(k))).toEqual([])
    expect(res.thumbnail).toBeNull()
  })

  it("leaves plain text alone", async () => {
    const res = await processFile(
      path.join(dir, "x.txt"),
      { kind: "document", mimeType: "text/plain", fileName: "document.txt" },
      dir,
      tools,
    )
    expect(res).toEqual({ cleaned: null, thumbnail: null })
  })

  it("refuses a file that still has GPS, and a file the tools can't read", async () => {
    const photo = path.join(dir, "still.jpg")
    ffmpeg("-f", "lavfi", "-i", "testsrc=size=64x64", "-frames:v", "1", photo)
    exif(photo, ...GPS)
    await expect(assertClean(photo, tools)).rejects.toThrow(/GPSLatitude/)

    const junk = path.join(dir, "junk.mp4")
    execFileSync("sh", ["-c", `echo "not a video" > "${junk}"`])
    await expect(
      processFile(junk, { kind: "video", mimeType: "video/mp4", fileName: "video.mp4" }, out("junk"), tools),
    ).rejects.toBeInstanceOf(PermanentError)
  })
})
