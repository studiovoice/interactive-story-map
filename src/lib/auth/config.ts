/**
 * The Better Auth setup, as a factory so the app (`./server.ts`), scripts and Better Auth's
 * schema generator can each pass their own database. Pure: no `server-only`.
 *
 * Staff only, invite only: there is no sign-up. Admins create accounts (`pnpm admin:create` for
 * the first one); people sign in with a one-time code. No passwords. The code is emailed, or, with
 * SIGN_IN_DELIVERY=links (no email set up yet), put in a sign-in link that an admin hands over.
 */
import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { nextCookies } from "better-auth/next-js"
import { admin, emailOTP } from "better-auth/plugins"
import * as authSchema from "../data/drizzle/auth-schema" // relative: the schema generator doesn't resolve @/
import { sendEmail, signInCodeEmail } from "./email"
import { ac, roles } from "./permissions"

export const APP_NAME = "VOICE Story Map"
/**
 * How sign-in codes reach people. `email`: they ask for one on /sign-in and it's emailed (Resend).
 * `links`: nothing is emailed; an admin gets a sign-in link for them from /admin/users (or
 * `pnpm admin:sign-in-link`) and sends it some other way. For before the org's email is set up.
 */
export type SignInDelivery = "email" | "links"

export function signInDelivery(): SignInDelivery {
  return process.env.SIGN_IN_DELIVERY === "links" ? "links" : "email"
}

/** How long a sign-in code works. Longer for links, which pass through a person first. */
export function signInCodeMinutes(delivery = signInDelivery()): number {
  return delivery === "links" ? 60 : 10
}

type CreateAuthOptions = {
  /**
   * Runs work after the response is sent. The app passes Next's `after()`, so a serverless
   * function stays alive until the email is out; scripts leave it unset and just start it.
   */
  runInBackground?: (task: Promise<unknown>) => void
}

const DAY = 60 * 60 * 24
/** Inviting people, changing roles and banning need a sign-in from the last day. */
export const FRESH_SIGN_IN_SECONDS = DAY

/**
 * The admin plugin's HTTP routes, closed: staff are managed through our server actions
 * (src/lib/actions.ts), which also need a fresh sign-in, refuse changes to your own account and
 * write the audit log. The actions call the same endpoints through `auth.api`, which these don't
 * block.
 */
const ADMIN_HTTP_PATHS = [
  "create-user",
  "update-user",
  "remove-user",
  "set-role",
  "set-user-password",
  "ban-user",
  "unban-user",
  "get-user",
  "list-users",
  "list-user-sessions",
  "revoke-user-session",
  "revoke-user-sessions",
  "impersonate-user",
  "stop-impersonating",
  "has-permission",
].map((p) => `/admin/${p}`)

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any Drizzle Postgres database (postgres.js, PGlite)
export function createAuth(db: any, { runInBackground = (task) => void task }: CreateAuthOptions = {}) {
  const delivery = signInDelivery()
  const codeMinutes = signInCodeMinutes(delivery)
  return betterAuth({
    appName: APP_NAME,
    // BETTER_AUTH_SECRET and BETTER_AUTH_URL are read from the environment.
    // Better Auth's tables live in their own Postgres schema, `auth` (ours are in `public`).
    database: drizzleAdapter(db, { provider: "pg", schema: authSchema, usePlural: true, schemaName: "auth" }),
    // Only email codes. No passwords, and no social sign-in.
    emailAndPassword: { enabled: false },
    disabledPaths: ADMIN_HTTP_PATHS,
    session: {
      // Sliding 7-day sessions, renewed at most once a day while in use.
      expiresIn: 7 * DAY,
      updateAge: DAY,
      // Changing roles, banning, and other sensitive actions need a sign-in from the last day.
      freshAge: FRESH_SIGN_IN_SECONDS,
      // No cookie cache: a ban or role change applies on the next request.
    },
    rateLimit: {
      // Kept in Postgres: in-memory counters don't work across serverless instances.
      storage: "database",
    },
    plugins: [
      emailOTP({
        // Invite only: a code is never sent to an address without an account.
        disableSignUp: true,
        expiresIn: codeMinutes * 60,
        allowedAttempts: 3,
        storeOTP: "hashed",
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== "sign-in") return
          // Links mode: codes are only made by admins (`createVerificationOTP`, which doesn't call
          // this), so a code asked for on the sign-in page goes nowhere. Locally it's still printed.
          if (delivery === "links" && process.env.NODE_ENV === "production") return
          // Not awaited (Better Auth's advice, against timing attacks); errors are logged.
          runInBackground(
            sendEmail(signInCodeEmail(email, otp, APP_NAME, codeMinutes)).catch((err) =>
              console.error("Sending the sign-in code failed:", err),
            ),
          )
        },
      }),
      admin({
        ac,
        roles,
        defaultRole: "curator",
        adminRoles: ["admin"],
        bannedUserMessage: "This account has been disabled. Ask an admin if you think this is a mistake.",
      }),
      // Must be last: lets server actions set the session cookie.
      nextCookies(),
    ],
  })
}

export type Auth = ReturnType<typeof createAuth>

/**
 * A one-time sign-in link for an existing account, without sending anything: for links mode, and
 * `pnpm admin:sign-in-link`. Server-only (`createVerificationOTP` has no HTTP route). The code is
 * in the fragment (#), which browsers never send to the server, so it stays out of request logs.
 * It replaces any code they had, works once, and expires after `signInCodeMinutes()`.
 */
export async function createSignInLink(auth: Auth, email: string, baseUrl: string): Promise<string> {
  const code = await auth.api.createVerificationOTP({ body: { email, type: "sign-in" } })
  const fragment = new URLSearchParams({ email, code })
  return `${baseUrl.replace(/\/$/, "")}/sign-in#${fragment}`
}
