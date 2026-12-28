import { can, type Role } from "./permissions"

/**
 * Remembers in this browser that staff are signed in, so the header is right from the first paint. Pages are
 * prerendered the same for everyone and the session loads after that, so staff would see the public links first.
 *
 * It sets `data-staff` on <html>, for CSS to pick the links until the session is known (app-header.tsx). Only a
 * hint for what to show: it can be out of date, and the server checks every page and action itself.
 */
const KEY = "voice-staff"

/** `reviewer`: also gets the Review link. */
type StaffHint = "staff" | "reviewer"

/** Runs in <head>, before anything is painted. */
export const staffHintScript = `try{var s=localStorage.getItem("${KEY}");if(s)document.documentElement.dataset.staff=s}catch(e){}`

/** Call once the session is known; null for the public. */
export function saveStaffHint(role: Role | null) {
  const hint: StaffHint | null = !role ? null : seesReview(role) ? "reviewer" : "staff"
  if (hint) document.documentElement.dataset.staff = hint
  else delete document.documentElement.dataset.staff
  try {
    if (hint) localStorage.setItem(KEY, hint)
    else localStorage.removeItem(KEY)
  } catch {
    // Storage is blocked: the links switch after the session loads.
  }
}

/** Anything to do on the review pages (see ReviewNav). */
const seesReview = (role: Role) =>
  can(role, { point: ["screen"] }) || can(role, { story: ["review"] }) || can(role, { report: ["moderate"] })
