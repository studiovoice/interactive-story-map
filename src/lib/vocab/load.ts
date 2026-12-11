/**
 * Turns the vocabulary CSVs (`data/vocab/`) into rows for the `issues` and `space_types` tables.
 * Pure, so tests and `scripts/seed-vocab.ts` share it.
 */
import type { Issue, SpaceType } from "@/lib/domain/schema"
import { parseCsv } from "./csv"

/** "Prisoners' rights" → "prisoners-rights"; "bridges (built works)" → "bridges"; "LGBTQ+ rights" → "lgbtq-rights". */
export function slugify(label: string): string {
  return label
    .replace(/\(.*?\)/g, "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

function required(row: Record<string, string>, column: string, line: number): string {
  const value = row[column]
  if (value === undefined) throw new Error(`Missing column "${column}"`)
  if (!value) throw new Error(`Row ${line}: "${column}" is empty`)
  return value
}

function uniqueIds<T extends { id: string }>(rows: T[], what: string): T[] {
  const seen = new Set<string>()
  for (const r of rows) {
    if (!r.id) throw new Error(`${what}: a row has no usable label`)
    if (seen.has(r.id)) throw new Error(`${what}: two rows have the id "${r.id}"; rename one`)
    seen.add(r.id)
  }
  return rows
}

/** Columns: issue, lcsh_heading, lcsh_uri, use_for. */
export function loadIssues(csv: string): Issue[] {
  const rows = parseCsv(csv).map((r, i): Issue => {
    const label = required(r, "issue", i + 2)
    return {
      id: slugify(label),
      label,
      lcshHeading: r.lcsh_heading || null,
      lcshUri: r.lcsh_uri || null,
      description: r.use_for ?? "",
      position: i,
    }
  })
  return uniqueIds(rows, "Issues")
}

/**
 * Columns: term, source, getty_aat_id, uri, space_group, public_or_private,
 * definition_condensed_from_getty, voice_use_note, display_label, help_text.
 * `display_label` falls back to the term without its qualifier ("bridges (built works)" → "Bridges").
 */
export function loadSpaceTypes(csv: string): SpaceType[] {
  const rows = parseCsv(csv).map((r, i): SpaceType => {
    const term = required(r, "term", i + 2)
    return {
      id: slugify(term),
      term,
      label: r.display_label || capitalize(term.replace(/\s*\(.*?\)\s*/g, " ").trim()),
      group: r.space_group || "Other",
      access: r.public_or_private ?? "",
      definition: r.definition_condensed_from_getty ?? "",
      useNote: r.voice_use_note ?? "",
      helpText: r.help_text ?? "",
      source: required(r, "source", i + 2),
      sourceId: r.getty_aat_id || null,
      uri: r.uri || null,
      position: i,
    }
  })
  return uniqueIds(rows, "Space types")
}
