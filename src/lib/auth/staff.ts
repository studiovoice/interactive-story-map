import "server-only"

import { asc, eq, sql } from "drizzle-orm"
import { connection } from "next/server"
import { cache } from "react"
import { getDb } from "@/lib/data/drizzle/client"
import { sessions, users } from "@/lib/data/drizzle/auth-schema"
import { isRole, type Role } from "./permissions"

export type StaffMember = { id: string; name: string; email: string; role: Role | null; banned: boolean }

/**
 * Every staff account, for showing who added a point and filtering by it. Staff pages only: it
 * includes emails. Small (a team), so it's read whole.
 */
export const listStaff = cache(async (): Promise<StaffMember[]> => {
  await connection()
  const rows = await getDb()
    .select({ id: users.id, name: users.name, email: users.email, role: users.role, banned: users.banned })
    .from(users)
    .orderBy(asc(users.name))
  return rows.map((r) => ({ ...r, role: isRole(r.role) ? r.role : null, banned: !!r.banned }))
})

export type StaffAccount = StaffMember & {
  banReason: string | null
  /** When the account was created (invited). */
  joinedAt: string
  /** Whether they've ever signed in (Better Auth marks the email verified on the first code). */
  hasSignedIn: boolean
  /**
   * The latest use of a session they still have. Sessions are renewed at most once a day, so it's
   * to the day, and it's gone once they sign out or are signed out.
   */
  lastActiveAt: string | null
  /** Sessions that haven't expired: browsers or devices still signed in. */
  activeSessions: number
}

/** Every staff account with its sign-in activity, for /admin/users. Admins only (emails, bans). */
export async function listStaffAccounts(): Promise<StaffAccount[]> {
  await connection()
  const rows = await getDb()
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      banned: users.banned,
      banReason: users.banReason,
      joinedAt: users.createdAt,
      hasSignedIn: users.emailVerified,
      lastActiveAt: sql<Date | string | null>`max(${sessions.updatedAt})`,
      activeSessions: sql<number>`count(${sessions.id}) filter (where ${sessions.expiresAt} > now())`.mapWith(Number),
    })
    .from(users)
    .leftJoin(sessions, eq(sessions.userId, users.id))
    .groupBy(users.id)
    .orderBy(asc(users.name))
  return rows.map((r) => ({
    ...r,
    role: isRole(r.role) ? r.role : null,
    banned: !!r.banned,
    banReason: r.banned ? r.banReason : null,
    joinedAt: r.joinedAt.toISOString(),
    lastActiveAt: r.lastActiveAt ? new Date(r.lastActiveAt).toISOString() : null,
  }))
}
