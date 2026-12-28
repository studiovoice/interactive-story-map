/**
 * Google sign-in, through Better Auth's real routes and tables (PGlite). Only Google's token
 * endpoint is faked. Checks what our settings are for: invited people get in, nobody else does.
 */
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm"
import { postgis } from "@electric-sql/pglite-postgis"
import { eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { migrate } from "drizzle-orm/pglite/migrator"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { createAuth, googleSignInEnabled, type Auth } from "@/lib/auth/config"
import { accounts, sessions, users } from "@/lib/data/drizzle/auth-schema"

const BASE = "http://localhost:3000"

let client: PGlite
let db: ReturnType<typeof drizzle>
let auth: Auth
/** Who Google says is signing in. */
let profile: { sub: string; email: string; email_verified: boolean; name: string }

beforeAll(async () => {
  client = await PGlite.create({ extensions: { postgis, pg_trgm } })
  db = drizzle(client)
  await migrate(db, { migrationsFolder: path.resolve(__dirname, "../../../../drizzle") })

  vi.stubEnv("BETTER_AUTH_URL", BASE)
  vi.stubEnv("BETTER_AUTH_SECRET", "a-secret-only-for-these-tests-0123456789")
  vi.stubEnv("GOOGLE_CLIENT_ID", "client-id")
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret")
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url !== "https://oauth2.googleapis.com/token") throw new Error(`Unexpected request: ${url}`)
    return Response.json({ access_token: "google-access", id_token: unsignedJwt(profile), token_type: "Bearer" })
  })
  auth = createAuth(db)
})

afterAll(async () => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  await client.close()
})

beforeEach(async () => {
  await db.delete(users) // and, by cascade, accounts and sessions
  profile = { sub: "google-1", email: "ana@example.org", email_verified: true, name: "Ana at Google" }
  await auth.api.createUser({ body: { email: "ana@example.org", name: "Ana", role: "curator" } })
})

function unsignedJwt(claims: object) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")
  return `${part({ alg: "RS256" })}.${part(claims)}.signature`
}

/** The whole round trip: start on /sign-in, come back from Google. Returns where it ends up. */
async function signInWithGoogle(body: object = {}) {
  const start = await auth.handler(
    new Request(`${BASE}/api/auth/sign-in/social`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE },
      body: JSON.stringify({
        provider: "google",
        callbackURL: "/points?view=table",
        errorCallbackURL: "/sign-in?next=%2Fpoints",
        ...body,
      }),
    }),
  )
  expect(start.status).toBe(200)
  const google = new URL(((await start.json()) as { url: string }).url)
  const cookie = start.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ")
  const callback = `${BASE}/api/auth/callback/google?code=abc&state=${google.searchParams.get("state")}`
  const back = await auth.handler(new Request(callback, { headers: { cookie } }))
  return {
    google,
    location: new URL(back.headers.get("location")!, BASE),
    signedIn: back.headers.getSetCookie().some((c) => c.includes("session_token=") && !c.includes("session_token=;")),
  }
}

describe("signing in with Google", () => {
  it("signs in someone who was invited, on their first visit, and keeps their account", async () => {
    const res = await signInWithGoogle()
    expect(res.google.origin).toBe("https://accounts.google.com")
    expect(res.google.searchParams.get("redirect_uri")).toBe(`${BASE}/api/auth/callback/google`)
    expect(res.location.pathname + res.location.search).toBe("/points?view=table")
    expect(res.signedIn).toBe(true)

    const all = await db.select().from(users)
    expect(all).toHaveLength(1)
    // `emailVerified` is what the Staff page reads as "has signed in".
    expect(all[0]).toMatchObject({ name: "Ana", role: "curator", emailVerified: true })
  })

  it("stores no Google tokens, also when they come back", async () => {
    await signInWithGoogle()
    expect((await signInWithGoogle()).signedIn).toBe(true)
    const rows = await db.select().from(accounts)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ accountId: "google-1", accessToken: null, refreshToken: null, idToken: null })
  })

  it("refuses anyone who wasn't invited, even if the request asks to sign up", async () => {
    profile = { ...profile, sub: "google-2", email: "stranger@example.org" }
    for (const body of [{}, { requestSignUp: true }]) {
      const res = await signInWithGoogle(body)
      expect(res.location.pathname).toBe("/sign-in")
      expect(res.location.searchParams.get("next")).toBe("/points")
      expect(res.location.searchParams.get("error")).toBe("signup_disabled")
      expect(res.signedIn).toBe(false)
    }
    expect(await db.select().from(users)).toHaveLength(1)
  })

  it("refuses an address Google hasn't verified", async () => {
    profile = { ...profile, email_verified: false }
    const res = await signInWithGoogle()
    expect(res.location.searchParams.get("error")).toBe("account_not_linked")
    expect(res.signedIn).toBe(false)
    expect(await db.select().from(accounts)).toHaveLength(0)
  })

  it("refuses a disabled account, linked before or not", async () => {
    const disable = (banned: boolean) => db.update(users).set({ banned }).where(eq(users.email, "ana@example.org"))
    for (const linkedBefore of [false, true]) {
      if (linkedBefore) {
        await disable(false)
        await signInWithGoogle()
        await db.delete(sessions)
      }
      await disable(true)
      const res = await signInWithGoogle()
      expect(res.location.pathname).toBe("/sign-in")
      expect(res.location.searchParams.get("error")).toBe("BANNED_USER")
      expect(res.signedIn).toBe(false)
      expect(await db.select().from(sessions)).toHaveLength(0)
    }
  })

  it("sends a sign-in it can't trace back to /sign-in", async () => {
    const back = await auth.handler(new Request(`${BASE}/api/auth/callback/google?code=abc&state=unknown`))
    expect(back.headers.get("location")).toMatch(/^\/sign-in\?error=state_mismatch/)
  })

  it("still signs in with a code", async () => {
    const otp = await auth.api.createVerificationOTP({ body: { email: "ana@example.org", type: "sign-in" } })
    const res = await auth.api.signInEmailOTP({ body: { email: "ana@example.org", otp } })
    expect(res.user.email).toBe("ana@example.org")
  })

  it("is off without a Google client", async () => {
    expect(googleSignInEnabled()).toBe(true)
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "")
    try {
      expect(googleSignInEnabled()).toBe(false)
      const res = await createAuth(db).handler(
        new Request(`${BASE}/api/auth/sign-in/social`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: BASE },
          body: JSON.stringify({ provider: "google", callbackURL: "/map" }),
        }),
      )
      expect(res.status).toBe(404)
    } finally {
      vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret")
    }
  })
})
