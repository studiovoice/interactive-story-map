/**
 * When a photo was taken, from its EXIF data, as local wall-clock time ("YYYY-MM-DDTHH:mm"), or
 * null. Read in the browser only: the uploaded copy doesn't have it (see `cleanPhoto`).
 */
export async function photoTime(file: File): Promise<string | null> {
  try {
    const { parse } = await import("exifr")
    const data = (await parse(file, { pick: ["DateTimeOriginal", "CreateDate"] })) as
      { DateTimeOriginal?: Date; CreateDate?: Date } | undefined
    const d = data?.DateTimeOriginal ?? data?.CreateDate
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) return null
    const pad = (n: number) => String(n).padStart(2, "0")
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
  } catch {
    return null
  }
}
