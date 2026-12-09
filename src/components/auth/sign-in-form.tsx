"use client"

import { ArrowLeftIcon, LoaderCircleIcon, LogOutIcon, MailIcon } from "lucide-react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { authClient, signOut, useSession } from "@/lib/auth/client"
import type { SignInDelivery } from "@/lib/auth/config"

/** Only same-site paths, so ?next= can't send people to another site after signing in. */
function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/"
}

/** A sign-in link's `#email=…&code=…` (see `createSignInLink`), if this page was opened from one. */
function linkFromHash(): { email: string; code: string } | null {
  // The form only renders in the browser (it reads search params behind a boundary), but be safe.
  if (typeof window === "undefined") return null
  const hash = new URLSearchParams(window.location.hash.slice(1))
  const email = hash.get("email")
  const code = hash.get("code")
  return email && code ? { email, code } : null
}

/**
 * Staff sign-in: email → a one-time code by email → signed in. There's no sign-up; codes are
 * only sent to addresses with an account, and the form says the same thing either way.
 *
 * Links mode (no email set up): admins send people a sign-in link that carries the email and code;
 * opening it offers a one-click sign-in here. Without one, they can type a code an admin gave them.
 */
export function SignInForm({ delivery }: { delivery: SignInDelivery }) {
  const router = useRouter()
  const params = useSearchParams()
  const next = safeNext(params.get("next"))
  const { data: session, isPending: sessionPending } = useSession()

  /** The sign-in link this page was opened from, until it's used or set aside. */
  const [link, setLink] = useState(linkFromHash)
  const [step, setStep] = useState<"email" | "code">(delivery === "links" || link ? "code" : "email")
  // Prefilled from a sign-in link, or an invite email's link.
  const [email, setEmail] = useState(link?.email ?? params.get("email") ?? "")
  const [code, setCode] = useState(link?.code ?? "")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Take the code off the address bar (and out of history) once it's been read.
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname + window.location.search)
  }, [])

  async function signInWith(failed?: string) {
    setBusy(true)
    setError(null)
    const { error } = await authClient.signIn.emailOtp({ email: email.trim(), otp: code.trim() })
    if (error) {
      setBusy(false)
      return setError(failed ?? error.message ?? "That code didn't work.")
    }
    setLink(null)
    router.replace(next)
    router.refresh()
  }

  async function sendCode(e?: FormEvent) {
    e?.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email: email.trim(), type: "sign-in" })
    setBusy(false)
    if (error) return setError(error.message ?? "Couldn't send a code. Try again in a minute.")
    setCode("")
    setStep("code")
  }

  function verify(e: FormEvent) {
    e.preventDefault()
    void signInWith()
  }

  // Opened from a sign-in link: one click to use it. Not automatic, so someone already signed in
  // here (an admin trying a link they made) isn't switched to another account by surprise.
  if (link && !sessionPending) {
    const signedInAs = session?.user.email
    return (
      <Card>
        <CardHeader>
          <CardTitle>Sign in as {link.email}</CardTitle>
          <CardDescription>
            {signedInAs
              ? `You're signed in here as ${signedInAs}. Sign out first to use this link, or keep it for ${link.email}.`
              : "From the sign-in link an admin sent you. It works once."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {error && <FieldError>{error}</FieldError>}
          <div className="flex flex-wrap gap-2">
            {signedInAs ? (
              <>
                <Button onClick={() => signOut()}>
                  <LogOutIcon /> Sign out
                </Button>
                <Button variant="outline" asChild>
                  <Link href={next}>Stay signed in</Link>
                </Button>
              </>
            ) : error ? (
              <Button variant="outline" onClick={() => setLink(null)}>
                <ArrowLeftIcon /> Back to sign-in
              </Button>
            ) : (
              <Button
                disabled={busy}
                onClick={() => signInWith("This link has expired or was already used. Ask an admin for a new one.")}
              >
                {busy && <LoaderCircleIcon className="animate-spin" />} {busy ? "Signing in…" : "Sign in"}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    )
  }

  if (session && !sessionPending) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>You&apos;re signed in</CardTitle>
          <CardDescription>As {session.user.email}.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href={next}>Continue</Link>
          </Button>
          <Button variant="outline" onClick={() => signOut()}>
            <LogOutIcon /> Sign out
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sign in</CardTitle>
        <CardDescription>
          {delivery === "links"
            ? "For staff (admins and curators). Open the sign-in link an admin sent you, or enter the code from it. Don't have one, or it expired? Ask an admin for a new one."
            : step === "email"
              ? "For staff (admins and curators). We'll email you a one-time code."
              : `If ${email.trim()} has an account, a code is on its way. It works once and expires in 10 minutes.`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {step === "email" ? (
          <form onSubmit={sendCode} className="flex flex-col gap-4">
            <Field data-invalid={!!error}>
              <FieldLabel htmlFor="email">Email</FieldLabel>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <FieldError>{error}</FieldError>
            </Field>
            <Button type="submit" disabled={busy || !email.trim()}>
              {busy ? <LoaderCircleIcon className="animate-spin" /> : <MailIcon />} Email me a code
            </Button>
          </form>
        ) : (
          <form onSubmit={verify} className="flex flex-col gap-4">
            {delivery === "links" && (
              <Field>
                <FieldLabel htmlFor="email">Email</FieldLabel>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
            )}
            <Field data-invalid={!!error}>
              <FieldLabel htmlFor="code">Code</FieldLabel>
              <Input
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                required
                autoFocus={delivery === "email"}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                className="font-mono text-lg tracking-[0.4em]"
              />
              <FieldError>{error}</FieldError>
              {delivery === "email" && (
                <FieldDescription>Didn&apos;t get it? Check spam, or send a new one.</FieldDescription>
              )}
            </Field>
            <Button type="submit" disabled={busy || code.length < 6 || !email.trim()}>
              {busy && <LoaderCircleIcon className="animate-spin" />} {busy ? "Signing in…" : "Sign in"}
            </Button>
            {delivery === "email" && (
              <div className="flex justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setStep("email")
                    setError(null)
                  }}
                >
                  <ArrowLeftIcon /> Different email
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => sendCode()}>
                  Send a new code
                </Button>
              </div>
            )}
          </form>
        )}
      </CardContent>
    </Card>
  )
}
