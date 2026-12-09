/**
 * The Turnstile site key (public), for the browser widget. Safe to import from client components:
 * `NEXT_PUBLIC_*` values are inlined at build time. See ./captcha.ts for the server half.
 */

/** Cloudflare's test key that always passes (visible widget), used outside production when unset. */
export const TEST_SITE_KEY = "1x00000000000000000000AA"

export function turnstileSiteKey(): string {
  const key = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY
  if (key) return key
  if (process.env.NODE_ENV === "production") throw new Error("NEXT_PUBLIC_TURNSTILE_SITE_KEY is not set.")
  return TEST_SITE_KEY
}
