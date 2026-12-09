import "server-only"

import { headers } from "next/headers"
import { after } from "next/server"
import { cache } from "react"
import { getDb } from "@/lib/data/drizzle/client"
import type { Audience } from "@/lib/data/repository"
import { createAuth, FRESH_SIGN_IN_SECONDS } from "./config"
import { can, isRole, type Permissions, type Role } from "./permissions"

/** The app's Better Auth instance. Its routes are mounted at /api/auth/* (src/app/api/auth). */
export const auth = createAuth(getDb(), { runInBackground: (task) => after(task) })

/** The raw session for this request (or null), deduped per request. */
const getSession = cache(async () => auth.api.getSession({ headers: await headers() }))

/** The signed-in staff member, narrowed to what pages and actions need. */
export type Viewer = { id: string; name: string; email: string; role: Role }

/**
 * Who is making this request, or null for the public. Reads the session cookie, so it's
 * request-time: call it inside a <Suspense> boundary, in a server action or a route handler.
 * Deduped per request. A user without a known role (or banned) counts as signed out.
 */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const session = await getSession()
  if (!session) return null
  const { id, name, email, role, banned } = session.user
  if (banned || !isRole(role)) return null
  return { id, name, email, role }
})

/**
 * Which reads this request gets (see `Audience`): `screener` for staff who may screen submissions,
 * `staff` for other staff, `public` for everyone else, including banned accounts. Request-time,
 * like `getViewer`.
 */
export async function getAudience(): Promise<Audience> {
  const viewer = await getViewer()
  if (!viewer) return "public"
  return can(viewer.role, { point: ["screen"] }) ? "screener" : "staff"
}

/** A mutation or read the viewer isn't allowed to do. Server actions turn it into an error message. */
export class AuthError extends Error {
  constructor(readonly reason: keyof typeof authErrorMessages) {
    super(authErrorMessages[reason])
    this.name = "AuthError"
  }
}

const authErrorMessages = {
  "signed-out": "Your session has ended. Sign in again to continue.",
  forbidden: "You don't have permission to do that.",
  "sign-in-again": "For this, you need to have signed in within the last day. Sign out, sign in again, then retry.",
}

/**
 * The real check, for server actions and route handlers: returns the viewer if they may do
 * everything in `permissions`, otherwise throws an `AuthError`.
 */
export async function requirePermission(permissions: Permissions): Promise<Viewer> {
  const viewer = await getViewer()
  if (!viewer) throw new AuthError("signed-out")
  if (!can(viewer.role, permissions)) throw new AuthError("forbidden")
  return viewer
}

/**
 * Like `requirePermission`, for sensitive changes (inviting people, roles, bans): the viewer must
 * also have signed in within `FRESH_SIGN_IN_SECONDS`, so a stolen or long-lived session can't be
 * used for them. A sliding session stays valid for a week; this counts from the sign-in itself.
 */
export async function requireFreshPermission(permissions: Permissions): Promise<Viewer> {
  const viewer = await requirePermission(permissions)
  const signedInAt = new Date((await getSession())?.session.createdAt ?? 0).getTime()
  if (Date.now() - signedInAt > FRESH_SIGN_IN_SECONDS * 1000) throw new AuthError("sign-in-again")
  return viewer
}
