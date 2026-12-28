"use client"

import { LoaderCircleIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { authClient } from "@/lib/auth/client"

/** What to say for the `?error=` that a Google sign-in comes back to /sign-in with. */
function errorMessage(code: string): string {
  switch (code) {
    case "signup_disabled":
      return "That Google account's email hasn't been invited. Choose the account you were invited with, or ask an admin."
    case "BANNED_USER":
      return "This account has been disabled. Ask an admin if you think this is a mistake."
    case "account_not_linked":
      return "Google hasn't verified that account's email. Sign in with a code instead."
    case "access_denied":
      return "Google sign-in was cancelled."
    default:
      return "Signing in with Google didn't work. Try again, or use a code."
  }
}

/**
 * Leaves for Google and comes back signed in at `next`, or here with an error code (`failed`).
 * Google only says who someone is: they need an account with that email (see lib/auth/config.ts).
 */
export function GoogleSignIn({ next, failed }: { next: string; failed: string | null }) {
  const [error, setError] = useState(failed && errorMessage(failed))
  const [busy, setBusy] = useState(false)

  // Coming back with the browser's Back button can restore the page as it was left: still busy.
  useEffect(() => {
    const restored = (e: PageTransitionEvent) => e.persisted && setBusy(false)
    window.addEventListener("pageshow", restored)
    return () => window.removeEventListener("pageshow", restored)
  }, [])

  async function start() {
    setBusy(true)
    setError(null)
    // On success the browser is already leaving, so it stays busy.
    const { error } = await authClient.signIn.social({
      provider: "google",
      callbackURL: next,
      errorCallbackURL: `/sign-in?${new URLSearchParams({ next })}`,
    })
    if (!error) return
    setBusy(false)
    setError(error.status === 429 ? "Too many tries. Wait a minute, then try again." : errorMessage(""))
  }

  return (
    <div className="flex flex-col gap-2">
      <Button type="button" className="h-11" disabled={busy} onClick={start}>
        {busy ? <LoaderCircleIcon className="animate-spin" /> : <GoogleLogo />}
        Continue with Google
      </Button>
      <FieldError className="text-center text-balance">{error}</FieldError>
    </div>
  )
}

/** Google's "G", in its own colors as its branding rules ask. */
function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden>
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}
