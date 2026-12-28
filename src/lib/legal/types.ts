/** One headed part of a legal page (see components/legal-page.tsx). */
export type LegalSection = { heading: string; points: string[] }

/**
 * How people reach the team about their content or data, shown at the end of both pages. Swap in a shared
 * email address when there is one: `{ label: "hello@example.org", href: "mailto:hello@example.org" }`.
 */
export const CONTACT = {
  label: "ttran.voice@gmail.com",
  href: "mailto:ttran.voice@gmail.com",
}
