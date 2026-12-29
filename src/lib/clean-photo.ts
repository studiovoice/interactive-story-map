/** Longest side of a cleaned photo, in pixels: sharp on any screen, and a small upload. */
const MAX_SIDE = 2400

/**
 * A photo saved again as a new JPEG, in the browser, before it's uploaded. Only the pixels are copied, so
 * hidden data (GPS, camera, time) stays behind. Null if this browser can't open it (HEIC, in most but Safari).
 */
export async function cleanPhoto(file: File): Promise<Blob | null> {
  let image: ImageBitmap
  try {
    // The right way up: the rotation is hidden data too.
    image = await createImageBitmap(file, { imageOrientation: "from-image" })
  } catch {
    return null
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  // JPEG has no transparency: without this, see-through parts turn black.
  ctx.fillStyle = "#fff"
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88))
}

/** `cleanPhoto` as a file to upload in the original's place: the same name, ending in .jpg. */
export async function cleanPhotoFile(file: File): Promise<File | null> {
  const blob = await cleanPhoto(file)
  return blob && new File([blob], `${file.name.replace(/\.[^.]*$/, "") || "photo"}.jpg`, { type: blob.type })
}
