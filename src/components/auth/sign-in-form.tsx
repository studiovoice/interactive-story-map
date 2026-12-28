"use client"

import { LoaderCircleIcon } from "lucide-react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useState, type FormEvent, type ReactNode } from "react"
import { GoogleSignIn } from "@/components/auth/google-sign-in"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldError, FieldLabel, FieldSeparator } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { authClient, signOut, useSession } from "@/lib/auth/client"
import type { SignInDelivery } from "@/lib/auth/config"

/** Only same-site paths, so ?next= can't send people to another site after signing in. */
function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/map"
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
 *
 * `google`: "Continue with Google" is offered too, above the code form.
 */
export function SignInForm({ delivery, google }: { delivery: SignInDelivery; google: boolean }) {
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

  /** Why a Google sign-in failed, when it sent them back here. */
  const [googleError] = useState(() => params.get("error"))

  // Take the code and any Google error off the address bar (and out of history) once they've been read.
  useEffect(() => {
    const url = new URL(window.location.href)
    if (!url.hash && !url.searchParams.has("error")) return
    url.hash = ""
    url.searchParams.delete("error")
    url.searchParams.delete("error_description")
    window.history.replaceState(null, "", url.pathname + url.search)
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
    return signedInAs ? (
      <Panel
        title="You're already signed in"
        description={
          <>
            As <Strong>{signedInAs}</Strong>. Sign out to use the link for <Strong>{link.email}</Strong>.
          </>
        }
      >
        <Button onClick={() => signOut().then(() => router.refresh())}>Sign out</Button>
        <Button variant="ghost" asChild>
          <Link href={next}>Stay signed in</Link>
        </Button>
      </Panel>
    ) : (
      <Panel title={`Sign in as ${link.email}`} description="From the sign-in link an admin sent you. It works once.">
        {error && <FieldError className="text-center">{error}</FieldError>}
        {error ? (
          <Button variant="ghost" onClick={() => setLink(null)}>
            Back to sign-in
          </Button>
        ) : (
          <Button
            disabled={busy}
            autoFocus
            onClick={() => signInWith("This link has expired or was already used. Ask an admin for a new one.")}
          >
            {busy && <LoaderCircleIcon className="animate-spin" />}
            {busy ? "Signing in…" : "Sign in"}
          </Button>
        )}
      </Panel>
    )
  }

  if (session && !sessionPending) {
    return (
      <Panel
        title="You're signed in"
        description={
          <>
            as <Strong>{session.user.email}</Strong>
          </>
        }
      >
        <Button asChild>
          <Link href={next}>Continue</Link>
        </Button>
        <Button variant="ghost" onClick={() => signOut().then(() => router.refresh())}>
          Sign out
        </Button>
      </Panel>
    )
  }

  const googleSignIn = google && (
    <>
      <GoogleSignIn next={next} failed={googleError} />
      <FieldSeparator className="my-0 *:data-[slot=field-separator-content]:bg-card">or</FieldSeparator>
    </>
  )

  if (step === "email") {
    return (
      <Panel
        description={
          google
            ? "Invite only. Use the Google account you were invited with, or get a one-time code by email."
            : "Invite only. We'll email you a one-time code."
        }
      >
        {googleSignIn}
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
            {busy && <LoaderCircleIcon className="animate-spin" />}
            Continue
          </Button>
        </form>
      </Panel>
    )
  }

  return (
    <Panel
      title={delivery === "email" ? "Check your email" : undefined}
      description={
        delivery === "email" ? (
          <>
            Enter the code sent to <Strong>{email.trim()}</Strong>
          </>
        ) : google ? (
          "Invite only. Use the Google account you were invited with, or the email and code from an admin's sign-in link."
        ) : (
          "Invite only. Use the sign-in link an admin sent you, or enter its email and code."
        )
      }
    >
      {delivery === "links" && googleSignIn}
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
            placeholder="000000"
            className="h-11 text-center font-mono text-lg tracking-[0.5em] placeholder:text-muted-foreground/40"
          />
          <FieldError>{error}</FieldError>
        </Field>
        <Button type="submit" disabled={busy || code.length < 6 || !email.trim()}>
          {busy && <LoaderCircleIcon className="animate-spin" />}
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
      <p className="pt-1 text-center text-xs text-muted-foreground">
        {delivery === "email" ? (
          <>
            <button
              type="button"
              className="hover:text-foreground"
              onClick={() => {
                setStep("email")
                setError(null)
              }}
            >
              Use a different email
            </button>
            {" · "}
            <button type="button" className="hover:text-foreground" disabled={busy} onClick={() => sendCode()}>
              Resend code
            </button>
          </>
        ) : (
          "No link, or it expired? Ask an admin for a new one."
        )}
      </p>
    </Panel>
  )
}

/** The sign-in card. No title on the first step: the page heading already says "Staff sign-in". */
function Panel({ title, description, children }: { title?: string; description: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        {title && <CardTitle>{title}</CardTitle>}
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">{children}</CardContent>
    </Card>
  )
}

function Strong({ children }: { children: ReactNode }) {
  return <span className="font-medium text-foreground">{children}</span>
}
