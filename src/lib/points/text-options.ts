/**
 * Labels for a point's text type and sourcing, shared by the public form (/submit) and the
 * staff point form so both record the same values with the same meaning. Pure: browser and server.
 *
 * The public form speaks to the submitter ("I took them"); staff labels describe the point
 * ("Taken by the submitter").
 */
import type { SourcingType, TextType } from "@/lib/domain/schema"

export const TEXT_TYPE_OPTIONS: { value: TextType; label: string; hint: string }[] = [
  { value: "description", label: "Description", hint: "What happened here" },
  { value: "testimony", label: "Testimony", hint: "Someone's own experience, in their words" },
  { value: "quote", label: "Quote", hint: "Someone else's words, quoted" },
]

/** `publicLabel` is what the submitter says of their file; `staffLabel` what staff see. */
export const SOURCING_OPTIONS: {
  value: SourcingType
  publicLabel: string
  staffLabel: string
}[] = [
  { value: "own", publicLabel: "I took it", staffLabel: "Taken by the submitter" },
  {
    value: "acquaintance",
    publicLabel: "Someone I know took it",
    staffLabel: "Taken by someone they know",
  },
  {
    value: "online",
    publicLabel: "I found it online",
    staffLabel: "Found online",
  },
]
