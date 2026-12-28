/**
 * The terms people agree to when they submit a point. Each submission records `TERMS_VERSION`, so
 * when the wording changes, bump the version: older submissions keep the version they agreed to.
 *
 * DRAFT for the prototype, not legal advice. The final wording needs review before the form opens
 * to the public.
 */
export const TERMS_VERSION = "2026-12-27-draft"

export type TermsSection = { heading: string; points: string[] }

/** In one place so the form's summary and the /terms page can't disagree. */
export const TERMS_SUMMARY = [
  "You took these files, or you have permission to share them.",
  "People who can be recognised agreed to be shown, or sharing them won't put them at risk.",
  "VOICE may show, archive and share your submission for its mapping and research work. You keep your copyright.",
  "Your submission is checked before anyone else sees it, and it may not be published.",
]

export const TERMS: TermsSection[] = [
  {
    heading: "What you're sharing",
    points: [
      "You took the photos, videos, recordings or documents you upload, or the person who did has agreed to you sharing them, or they're already public and you've said where you found them.",
      "What you write is true to the best of your knowledge. Testimony and quotes are your own words, or you have permission to share someone else's.",
      "Don't upload anything illegal, anything that harasses or threatens someone, or private information such as home addresses or phone numbers.",
    ],
  },
  {
    heading: "People in your files",
    points: [
      "If people can be recognised, they agreed to be shown, or the files were taken in public and sharing them won't put anyone at risk.",
      'Be careful with anyone who could be harmed by being identified, such as protesters, minors, or people without secure immigration status. If in doubt, choose "Hide the exact spot" and leave faces out.',
      "Files can hold hidden details, such as where a photo was taken. The form tells you if we don't remove them at the moment. Don't rely on us to blur faces.",
    ],
  },
  {
    heading: "How VOICE uses your submission",
    points: [
      "You keep the copyright. You give VOICE a free, non-exclusive, permanent licence to store, show, archive, edit for length and privacy, and share your submission for its mapping, education and research work, including in exports for researchers and archives.",
      "Your submission is reviewed before anyone else sees it. We may not publish it, and we may remove it later.",
      "Published points appear on a public map and in stories, credited as an anonymous contribution unless you say otherwise in the description.",
    ],
  },
  {
    heading: "Your privacy",
    points: [
      "We don't ask for your name or email, and you don't need an account.",
      "To stop spam, we keep a scrambled code made from your internet address for up to 7 days. We can't turn it back into your address.",
      'If a spot is hidden for privacy, the location we store for it is shifted, with the general area, never the exact spot. Your file may still hold it (see "People in your files").',
    ],
  },
  {
    heading: "Removing a submission",
    points: [
      "Anyone can report a published point. If something you submitted should come down, report it and say why, and we'll review it.",
    ],
  },
]
