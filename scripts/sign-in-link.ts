/**
 * Print a one-time sign-in link for an existing staff account, without sending anything. For when
 * email isn't set up (SIGN_IN_DELIVERY=links): how the first admin signs in, or anyone when no
 * admin is around to make a link in the app.
 *
 *   pnpm admin:sign-in-link you@example.org
 *
 * The link uses BETTER_AUTH_URL (default http://localhost:3000), so for a deployed app run it with
 * that app's DATABASE_URL and BETTER_AUTH_URL. It works once, replaces any earlier code for that
 * account, and expires after `signInCodeMinutes()` (an hour in links mode).
 */
import "./load-env"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/postgres-js"
import postgres from "postgres"
import { createAuth, createSignInLink, signInCodeMinutes } from "@/lib/auth/config"
import { users } from "@/lib/data/drizzle/auth-schema"

const email = process.argv[2]?.trim().toLowerCase()
const url = process.env.DATABASE_URL

if (!email || !email.includes("@")) fail("Usage: pnpm admin:sign-in-link <email>")
if (!url) fail("DATABASE_URL is not set. See .env.example.")

async function main(email: string, url: string) {
  const client = postgres(url, { max: 1, onnotice: () => {} })
  const db = drizzle(client)
  try {
    const [user] = await db.select().from(users).where(eq(users.email, email))
    if (!user) throw new Error(`No account for ${email}. Create it first: pnpm admin:create ${email}`)
    if (user.banned) throw new Error(`${email} is disabled. Re-enable it first (pnpm admin:create re-enables).`)
    const base = process.env.BETTER_AUTH_URL || "http://localhost:3000"
    const link = await createSignInLink(createAuth(db), email, base)
    console.log(`Sign-in link for ${email} (works once, within ${signInCodeMinutes()} minutes):\n\n${link}\n`)
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    process.exitCode = 1
  } finally {
    await client.end()
  }
}

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

void main(email, url)
