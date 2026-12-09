/**
 * Signs that a report's text is spam. A flagged report is still kept for moderators, but it never
 * holds anything (see `ModerationRepository.report`; the store also flags text copied from another
 * report). Deliberately loose: a real report that's flagged still reaches a moderator.
 */

/** A whole link: "https://…", "www.…", or a bare "name.com/…". */
const LINK = /(?:\bhttps?:\/\/|\bwww\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|io|ru|cn|xyz|info|biz|top)\b\S*/gi

export function looksLikeSpam(text: string): boolean {
  // One link can back up a report ("here's my original"); several look like advertising.
  if ((text.match(LINK) ?? []).length >= 2) return true
  // The same few words over and over.
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? []
  if (words.length >= 8 && new Set(words).size / words.length < 0.3) return true
  // Mostly not words (symbols, digits, one long run of a character).
  const letters = text.match(/\p{L}/gu)?.length ?? 0
  if (letters / Math.max(1, text.replace(/\s/g, "").length) < 0.5) return true
  return /(.)\1{9,}/u.test(text)
}
