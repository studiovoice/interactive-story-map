/**
 * The terms of service, which people also agree to when they submit something.
 */
import type { LegalSection } from "./types"

export const TERMS_VERSION = "2026-12-28"

/** The main points, next to the form's checkbox. In one place so they can't disagree with the full terms. */
export const TERMS_SUMMARY = [
  "You're at least 13 years old.",
  "You took these files, or you have permission to share them.",
  "People who can be recognized agreed to be shown, or sharing them won't put them at risk.",
  "VOICE may show, archive and share your submission for its mapping and research work. You keep your copyright.",
  "Your submission is checked before anyone else sees it, and it may not be published.",
]

export const TERMS: LegalSection[] = [
  {
    heading: "About these terms",
    points: [
      'VOICE Platform is run by the VOICE team ("VOICE", "we"). It\'s a public map and archive of what people did, saw and felt in public space.',
      "By using the site, you agree to these terms. If you don't agree, please don't use it.",
      "You must be at least 13 to share something here. If you're under 18, ask a parent or guardian first.",
    ],
  },
  {
    heading: "Using the site",
    points: [
      "You can look around without an account. Only the VOICE team has accounts.",
      "Don't break or overload the site, get around its checks, or collect content from it in bulk without asking us.",
      "Don't use anything here to identify, track, harass or harm the people shown or the people who shared it.",
    ],
  },
  {
    heading: "What you share",
    points: [
      "You took the photos, videos, recordings or documents you upload, or the person who did has agreed to you sharing them, or they're already public and you've said where you found them.",
      "What you write is true to the best of your knowledge. Testimony and quotes are your own words, or you have permission to share someone else's.",
      "Don't upload anything illegal, anything that harasses or threatens someone, or private information such as home addresses or phone numbers.",
    ],
  },
  {
    heading: "People in your files",
    points: [
      "If people can be recognized, they agreed to be shown, or the files were taken in public and sharing them won't put anyone at risk.",
      'Be careful with anyone who could be harmed by being identified, such as protesters, minors, or people without secure immigration status. If in doubt, choose "Hide the exact spot" and leave faces out.',
      "Videos and recordings can hold hidden details, such as where they were made. The form tells you if we don't remove them at the moment. Don't rely on us to blur faces.",
    ],
  },
  {
    heading: "How we use what you share",
    points: [
      "You keep the copyright. You give VOICE a free, non-exclusive, permanent licence to store, show, archive, edit for length and privacy, and share your submission for its mapping, education and research work, including in exports for researchers and archives.",
      "We review your submission before the public can see it. We may not publish it, and we may remove it later.",
      "Published submissions appear on a public map and in stories. We don't show who sent them unless you say so in what you write.",
    ],
  },
  {
    heading: "The exhibition guestbook",
    points: [
      "If you sign the guestbook, we may publish your photo, your message and the name you give on this site. Everyone in the photo must have agreed to that.",
      "A name is optional, and a first name or nickname is fine. The rest of these terms apply to guestbook entries too.",
    ],
  },
  {
    heading: "Taking something down",
    points: [
      "Anyone can report a published point or story with its Report button, for example because it shows them, puts someone at risk or uses their work without permission. We may hide it while we check.",
      "If you want something you shared taken down, report it or contact us and we'll review it. We don't know who sent what, so tell us enough to find it.",
      "If we take something down, we stop showing it here. We can't take back copies that other people already made.",
    ],
  },
  {
    heading: "Other people's content",
    points: [
      "What's on the map belongs to the people who made it. Ask them or us before you use it anywhere else, unless the law lets you.",
      "Submissions are people's own accounts. We check them before publishing, but we can't promise that everything is accurate or complete, and they aren't necessarily VOICE's views.",
      "The map and place search use data from OpenStreetMap contributors and other services, which have their own terms. We aren't responsible for other sites we link to.",
    ],
  },
  {
    heading: "No guarantees",
    points: [
      "The site is free and provided as it is. We may change it, pause it or close it, and it may have mistakes or stop working at times. Keep your own copy of anything you share.",
      "Don't rely on it for safety, navigation or legal decisions.",
      "As far as the law allows, VOICE isn't liable for losses that come from using the site.",
    ],
  },
  {
    heading: "Changes",
    points: [
      "We may update these terms. The date at the top shows the current version, and a submission stays under the version you agreed to when you sent it.",
    ],
  },
]
