/**
 * Labels for a point's text type, language and sourcing, shared by the public form (/submit) and the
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

/** `publicLabel` is said of all the files; `publicFileLabel` of one. */
export const SOURCING_OPTIONS: {
  value: SourcingType
  publicLabel: string
  publicFileLabel: string
  staffLabel: string
}[] = [
  { value: "own", publicLabel: "I took them", publicFileLabel: "I took it", staffLabel: "Taken by the submitter" },
  {
    value: "acquaintance",
    publicLabel: "Someone I know took them",
    publicFileLabel: "Someone I know took it",
    staffLabel: "Taken by someone they know",
  },
  {
    value: "online",
    publicLabel: "I found them online",
    publicFileLabel: "I found it online",
    staffLabel: "Found online",
  },
]

/** Common languages, by BCP 47 code, named in their own language. Other codes can still be stored. */
export const LANGUAGE_OPTIONS: { code: string; name: string }[] = [
  { code: "en", name: "English" },
  { code: "es", name: "Español" },
  { code: "pt", name: "Português" },
  { code: "fr", name: "Français" },
  { code: "ht", name: "Kreyòl ayisyen" },
  { code: "zh", name: "中文" },
  { code: "vi", name: "Tiếng Việt" },
  { code: "ar", name: "العربية" },
]

/** A language's name for a code, or the code itself if it isn't in the list. */
export function languageName(code: string): string {
  return LANGUAGE_OPTIONS.find((l) => l.code === code)?.name ?? code
}
