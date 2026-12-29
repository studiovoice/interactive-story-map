/**
 * The privacy policy. It describes what the app really does, so update it (and the date) with the code:
 * how long things are kept is in app/api/cron/cleanup, the reporter cookie in lib/reports/reporter.ts, IP
 * hashes in lib/submissions/ip.ts, staff sessions in lib/auth/config.ts. Adding analytics, error tracking or
 * another outside service means a new line here.
 */
import type { LegalSection } from "./types"

export const PRIVACY_UPDATED = "2026-12-28"

export const PRIVACY: LegalSection[] = [
  {
    heading: "In short",
    points: [
      "You don't need an account, and we don't ask for your name or email to look around, share something or report something. Only the exhibition guestbook asks for a name, and it's optional.",
      "We don't show ads, sell your information, or use analytics that follow you around.",
      "Videos and recordings you upload can contain hidden details, such as where they were made. Please read the next part before you share one.",
    ],
  },
  {
    heading: "When you share something",
    points: [
      "We keep what you send: the text, the place, the time, any file and links, plus which terms you agreed to and when. Only the VOICE team can see it until it's published. After that, anyone can.",
      "Before a photo is uploaded, your browser makes a new copy of it without hidden details such as GPS location, the time and the device. We never get the original. If the photo says when it was taken, the form fills in that time for you to check.",
      "Videos and recordings can hold the same hidden details. The form tells you if we don't remove them at the moment. If we don't, people who open the published file may be able to read them. Faces and voices may also identify people, and we may not blur or change them.",
      'If you choose "Hide the exact spot", we store and show a shifted location and the name of the general area, not the exact spot. To find that area\'s name, we send the spot to our place search service once. A video or recording may still hold the exact spot in its hidden details.',
    ],
  },
  {
    heading: "When you sign the exhibition guestbook",
    points: [
      "We keep your photo, your message, the name you give (if any) and when you sent it. If we publish your entry, all of that is public.",
      "Before your photo is uploaded, your browser makes a new copy of it without hidden details such as GPS location. We never get the original. We don't blur faces.",
    ],
  },
  {
    heading: "When you report something",
    points: [
      "We keep the reason and what you write. Only the VOICE team can see it, and we don't show who sent it.",
      "We set a cookie with a random code, kept for up to a year, so the same person isn't counted twice. We only store a scrambled version of that code.",
    ],
  },
  {
    heading: "Internet addresses",
    points: [
      "To stop spam, we turn your internet (IP) address into a scrambled code when you send a submission or a report. The code changes every day, and we don't save the address itself with it.",
      "The companies that run the site for us see your address when your browser connects to them, as with any website, and may keep it in their own logs.",
    ],
  },
  {
    heading: "What's saved in your browser",
    points: [
      "Your display settings and the last place you looked at on the map. They stay on your device and aren't sent to us.",
      "The cookie for reports described above, only if you send one.",
      "For the VOICE team only: a sign-in cookie and a note that you're signed in.",
    ],
  },
  {
    heading: "Accounts for the VOICE team",
    points: [
      "We keep each team member's name, email and role. While they're signed in, we also keep the internet address and browser they signed in with. Sign-ins end after a week without use.",
      "We keep a record of decisions such as publishing, rejecting or taking something down, and who made them.",
    ],
  },
  {
    heading: "Companies that help us run the site",
    points: [
      "Vercel hosts the site. Neon holds the database and the files people upload. An email service may send messages to the VOICE team.",
      "Google can confirm who a VOICE team member is, if they choose to sign in with it. We get their name, email and profile picture address from Google, and keep only the ID of their Google account. If you try to sign in with Google without an invite, Google sends us the same details, but we don't save them.",
      "Cloudflare Turnstile checks that you're a person when you send a form. It gets your internet address and details about your browser.",
      "OpenFreeMap provides the map. Your browser loads it from them, so they see your internet address and which parts of the map you load.",
      "Geoapify finds places. We send it what you type in place search, the area of the map you're looking at, and the location of submissions, but not your internet address.",
      "Some photos and videos load from the website they were found on, which then sees your internet address.",
      "These companies may handle information in countries other than yours.",
    ],
  },
  {
    heading: "Who else we share it with",
    points: [
      "Published content is public. We may also share submissions with researchers and archives, as the terms explain.",
      "We may have to hand over information if the law requires it. That's one reason we keep as little as we can.",
    ],
  },
  {
    heading: "How long we keep it",
    points: [
      "Published and accepted submissions: for as long as the archive runs, unless we take them down.",
      "Rejected submissions: about 30 days, then they're deleted with their files. We keep a short record of the decision, with the title and the reason.",
      "Scrambled internet addresses: about 7 days for submissions and 3 days for reports.",
      "Reports: about 90 days after we've dealt with them.",
      "Deleted content may stay in backups for a while longer.",
    ],
  },
  {
    heading: "Your choices",
    points: [
      "You can ask us what we have about you, or ask us to correct or delete it. We don't record who sent what, so tell us which submission it is, for example with a link, its title and when you sent it.",
      "If a published point or story shows you or puts you at risk, use its Report button. You don't have to say who you are.",
      "Depending on where you live, the law may give you more rights over your information. We'll respect them.",
    ],
  },
  {
    heading: "Children",
    points: [
      "Sharing something here is for people aged 13 or older. If you think a younger child sent us something, contact us and we'll delete it.",
    ],
  },
  {
    heading: "Changes",
    points: ["If we change how we handle information, we'll update this page and the date at the top."],
  },
]
