/**
 * How far a hidden spot is moved. Normally random (see `normalizePointLocation`), but someone sending
 * several things from one spot would then get a differently shifted circle for each, and the middle
 * of those circles gives the real spot away. So the same visitor's submissions from the same pin all
 * get the same shift.
 *
 * It's keyed by the secret, so nobody can work the shift out from the pin, and by the visitor's
 * (daily) IP hash, so nobody else can test a guess by hiding a pin of their own there.
 */
import { createHmac } from "node:crypto"
import type { LngLat } from "@/lib/domain/schema"
import type { SpotShift } from "@/lib/location"
import { submissionKey } from "./secret"

/** The shift for this visitor's pin, or undefined (a random one) when the visitor isn't known. */
export function spotShift(submitterHash: string | null, pin: LngLat, radiusM: number | null): SpotShift | undefined {
  if (!submitterHash) return undefined
  const digest = createHmac("sha256", submissionKey("shift"))
    .update(`${submitterHash}|${pin[0].toFixed(6)}|${pin[1].toFixed(6)}|${radiusM ?? ""}`)
    .digest()
  const unit = (at: number) => digest.readUIntBE(at, 6) / 2 ** 48
  return { distance: unit(0), bearing: unit(6) }
}
