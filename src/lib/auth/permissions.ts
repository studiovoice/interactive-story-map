/**
 * Roles and what they may do. One list for the server (Better Auth's admin plugin checks it) and
 * the browser (to hide buttons). Pure: no `server-only`, scripts and client components import it.
 *
 * Only staff have accounts. The public never signs in (see docs/staff-sign-in.md).
 *
 *   admin    everything: content, approving uploads, reviewing (publishing) stories, picking
 *            the featured ones, moderating reports, users and roles
 *   curator  collections and draft stories, submitting stories for review, deleting their own
 *            drafts, adding points, and a point's metadata (tags, time, time precision)
 *
 * The same as a table: docs/content-workflow.md, "Roles". Keep it in step with this file.
 */
import { createAccessControl } from "better-auth/plugins/access"
import { defaultStatements } from "better-auth/plugins/admin/access"

export const statements = {
  // Better Auth's own: managing users and their sessions.
  ...defaultStatements,
  // screen: see public submissions before they're accepted, and accept, reject or delete them.
  point: ["create", "edit-metadata", "edit", "delete", "screen"],
  // submit: send a draft for review, or withdraw one (in review or published) to edit it.
  // review: approve (publish) or send back; also edit a published story in place.
  // feature: pick the stories on the home page.
  // delete: any story; delete-own-draft: a draft you started.
  story: ["create", "edit", "submit", "review", "feature", "delete", "delete-own-draft"],
  collection: ["create", "edit", "delete"],
  // moderate: see reports and holds, hold anything, and keep up, fix or remove reported content.
  report: ["moderate"],
} as const

export const ac = createAccessControl(statements)

export const roles = {
  admin: ac.newRole({
    // No impersonation: with sensitive content, every action should be the admin's own.
    user: ["create", "list", "set-role", "ban", "delete", "set-email", "get", "update"],
    session: ["list", "revoke", "delete"],
    point: ["create", "edit-metadata", "edit", "delete", "screen"],
    story: ["create", "edit", "submit", "review", "feature", "delete", "delete-own-draft"],
    collection: ["create", "edit", "delete"],
    report: ["moderate"],
  }),
  curator: ac.newRole({
    point: ["create", "edit-metadata"],
    story: ["create", "edit", "submit", "delete-own-draft"],
    // Only collections whose stories are all drafts they may delete (checked in the action).
    collection: ["create", "edit", "delete"],
  }),
}

export type Role = keyof typeof roles
export const roleNames = Object.keys(roles) as Role[]

export const roleLabels: Record<Role, string> = { admin: "Admin", curator: "Curator" }

export const isRole = (value: unknown): value is Role => typeof value === "string" && value in roles

/** What a check asks for, e.g. `{ point: ["edit-metadata"] }`. Every listed action must be allowed. */
export type Permissions = { [K in keyof typeof statements]?: (typeof statements)[K][number][] }

/**
 * Whether `role` may do everything in `permissions`. `null` (the public, or an unknown role) may do
 * nothing. Pure, so the server (the real check) and the browser (hiding buttons) agree.
 */
export function can(role: Role | null | undefined, permissions: Permissions): boolean {
  if (!role || !isRole(role)) return false
  return roles[role].authorize(permissions as Parameters<(typeof roles)[Role]["authorize"]>[0]).success
}
