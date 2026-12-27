/**
 * How far a hidden spot is moved. Normally random (see `normalizePointLocation`), but someone sending
 * several things from one spot would then get a differently shifted circle for each, and the middle
 * of those circles gives the real spot away. So the same sender's points from the same pin all get the
 * same shift.
 *
 * It's keyed by the secret, so nobody can work the shift out from the pin, and by the sender (a
 * visitor's daily IP hash, or `staff:` and a user id), so nobody else can test a guess by hiding a pin
 * of their own there.
 */
import { createHmac } from "node:crypto"
import type { LngLat } from "@/lib/domain/schema"
import type { SpotShift } from "@/lib/location"
import { submissionKey } from "./secret"

/** The shift for this sender's pin, or undefined (a random one) when the sender isn't known. */
export function spotShift(sender: string | null, pin: LngLat, radiusM: number | null): SpotShift | undefined {
  if (!sender) return undefined
  const digest = createHmac("sha256", submissionKey("shift"))
    .update(`${sender}|${pin[0].toFixed(6)}|${pin[1].toFixed(6)}|${radiusM ?? ""}`)
    .digest()
  const unit = (at: number) => digest.readUIntBE(at, 6) / 2 ** 48
  return { distance: unit(0), bearing: unit(6) }
}
