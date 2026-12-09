/**
 * Cloudflare Turnstile, the captcha on public forms. The browser widget gets a token; the server
 * checks it here, once (tokens are single-use and expire after 5 minutes).
 *
 * Keys: NEXT_PUBLIC_TURNSTILE_SITE_KEY (browser) and TURNSTILE_SECRET_KEY (server). Outside
 * production, unset keys fall back to Cloudflare's published test keys, which always pass; in
 * production both are required.
 * https://developers.cloudflare.com/turnstile/troubleshooting/testing/
 */

/** Test keys that always pass (visible widget). */
export const TEST_SITE_KEY = "1x00000000000000000000AA"
export const TEST_SECRET_KEY = "1x0000000000000000000000000000000AA"

export function turnstileSiteKey(): string {
  const key = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
  if (key) return key
  if (process.env.NODE_ENV === "production") throw new Error("NEXT_PUBLIC_TURNSTILE_SITE_KEY is not set.")
  return TEST_SITE_KEY
}

function secretKey(): string {
  const key = process.env.TURNSTILE_SECRET_KEY
  if (key) return key
  if (process.env.NODE_ENV === "production") throw new Error("TURNSTILE_SECRET_KEY is not set.")
  return TEST_SECRET_KEY
}

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

/** Whether `token` is a fresh, valid Turnstile token. Network or Cloudflare errors count as "no". */
export async function verifyCaptcha(token: string, ip: string | null, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!token || token.length > 2048) return false
  const body = new URLSearchParams({ secret: secretKey(), response: token })
  if (ip) body.set("remoteip", ip)
  try {
    const res = await fetcher(VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return false
    const data = (await res.json()) as { success?: boolean }
    return data.success === true
  } catch (err) {
    console.error("Turnstile verification failed:", err)
    return false
  }
}
