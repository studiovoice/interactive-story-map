"use client"

import { ArrowLeftIcon, ArrowRightIcon, CameraIcon, LoaderIcon, RefreshCwIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { GuestbookCard } from "@/components/guestbook/guestbook-card"
import { Turnstile } from "@/components/submit/turnstile"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { cleanPhoto } from "@/lib/clean-photo"
import { GUESTBOOK, timeAtExhibition } from "@/lib/guestbook"
import { uploadsEnabled } from "@/lib/storage/client"
import { startGuestbookEntry, submitGuestbookEntry } from "@/lib/submissions/actions"
import { GUEST_MESSAGE_MAX, GUEST_NAME_MAX } from "@/lib/submissions/schema"
import { formatDateYear, parseLocal } from "@/lib/time"
import { cn } from "@/lib/utils"

type Errors = Record<string, string[] | undefined>
type Stage = "idle" | "preparing" | "checking" | "uploading" | "saving" | "done"

const STAGE_TEXT: Partial<Record<Stage, string>> = {
  checking: "Checking…",
  uploading: "Uploading…",
  saving: "Sending…",
}

type Step = "photo" | "message" | "sign"
const STEPS: Step[] = uploadsEnabled ? ["photo", "message", "sign"] : ["message", "sign"]

/** Which step the current history entry is for. The first step's entry is the page's own, without a mark. */
const entryStep = (): number => window.history.state?.guestbookStep ?? 0

/**
 * The guestbook, one thing at a time: a photo, a message (at least one of them), then their entry as a card to
 * sign. Sends like the Share form. Each step is a history entry, so going back in the browser goes back a step
 * instead of losing what they entered.
 */
export function GuestbookForm({ siteKey }: { siteKey: string }) {
  /** The cleaned photo (see `cleanPhoto`), never the original. */
  const [photo, setPhoto] = useState<{ blob: Blob; preview: string } | null>(null)
  const [message, setMessage] = useState("")
  const [name, setName] = useState("")
  const [agreed, setAgreed] = useState(false)
  const [token, setToken] = useState<string | null>(null)
  const [captchaReset, setCaptchaReset] = useState(0)
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [stage, setStage] = useState<Stage>("idle")
  const fileInput = useRef<HTMLInputElement>(null)
  const [{ at, back }, setPosition] = useState({ at: 0, back: false })
  const step = STEPS[at]
  const heading = useRef<HTMLHeadingElement>(null)
  const busy = stage !== "idle" && stage !== "done"

  /** The step on screen, for code that outlives a render. */
  const shownStep = useRef(at)
  const moving = useRef(false)

  function next() {
    window.history.pushState({ guestbookStep: at + 1 }, "")
    setPosition({ at: at + 1, back: false })
  }

  /** Goes back in the history to an earlier step; `popstate` then shows it. */
  function backTo(earlier: number) {
    if (earlier < shownStep.current) window.history.go(earlier - shownStep.current)
  }

  useEffect(() => {
    const show = (to: number) => setPosition((p) => (p.at === to ? p : { at: to, back: to < p.at }))
    const onPop = () => {
      moving.current = false
      show(entryStep())
    }
    window.addEventListener("popstate", onPop)

    // A reload empties the form but stays on the later step's entry: go to the entry of the step on screen.
    const ahead = entryStep() - shownStep.current
    if (ahead > 0 && !moving.current) {
      moving.current = true
      window.history.go(-ahead)
    } else if (ahead < 0) {
      show(entryStep())
    }
    return () => window.removeEventListener("popstate", onPop)
  }, [])

  // A new step starts at the top, and screen readers hear its heading. Not on the first load.
  useEffect(() => {
    if (shownStep.current === at) return
    shownStep.current = at
    window.scrollTo({ top: 0 })
    heading.current?.focus({ preventScroll: true })
  }, [at])

  /** Fixed: take the field's message away. */
  const clearError = (...fields: string[]) =>
    setErrors((e) => ({ ...e, ...Object.fromEntries(fields.map((f) => [f, undefined])) }))

  function changePhoto(next: typeof photo) {
    if (photo) URL.revokeObjectURL(photo.preview)
    setPhoto(next)
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return
    setStage("preparing")
    const blob = await cleanPhoto(file)
    setStage("idle")
    if (!blob) {
      setErrors((e) => ({ ...e, photo: ["This photo can't be opened here. Try another one, or a screenshot of it."] }))
      return
    }
    changePhoto({ blob, preview: URL.createObjectURL(blob) })
    clearError("photo", "message")
  }

  function fail(text: string, fieldErrors: Errors = {}) {
    setStage("idle")
    setErrors(fieldErrors)
    setFormError(text)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    if (step === "photo") return next()
    if (!photo && !message.trim()) {
      setErrors({ message: ["Write something, or go back and add a photo"] })
      backTo(STEPS.indexOf("message"))
      return
    }
    if (step === "message") return next()

    const missing: Errors = {}
    if (!agreed) missing.agreedToTerms = ["Agree to the terms to sign the guestbook"]
    if (!token) missing.captcha = ["Complete the check that you're a person"]
    setErrors(missing)
    setFormError(null)
    if (Object.keys(missing).length) return

    setStage("checking")
    try {
      const started = await startGuestbookEntry({ captchaToken: token!, photoSize: photo?.blob.size ?? null })
      // The token is used up either way.
      setCaptchaReset((n) => n + 1)
      if (!started.ok) return fail(started.error, started.fieldErrors)

      const [upload] = started.data.uploads
      if (upload && photo) {
        setStage("uploading")
        const { url, method, headers } = upload.upload
        const res = await fetch(url, { method, headers, body: photo.blob })
        if (!res.ok) throw new Error(`Upload failed with ${res.status}`)
      }

      setStage("saving")
      const saved = await submitGuestbookEntry(started.data.ticket, {
        name,
        message,
        photo: upload ? { id: upload.asset.id, storageKey: upload.asset.storageKey! } : null,
        agreedToTerms: true,
      })
      if (!saved.ok) return fail(saved.error, saved.fieldErrors)
    } catch (err) {
      console.error(err)
      return fail("It didn't send. Check your connection and try again.")
    }
    // Their card stays on screen with the thanks, and going back from it leaves the page.
    setStage("done")
    backTo(0)
    window.scrollTo({ top: 0 })
  }

  function startOver() {
    changePhoto(null)
    setMessage("")
    setName("")
    setAgreed(false)
    setToken(null)
    backTo(0)
    setStage("idle")
  }

  const card = (
    <GuestbookCard
      photoUrl={photo?.preview}
      message={message}
      name={name}
      footer={`${GUESTBOOK.placeName} · ${formatDateYear(parseLocal(timeAtExhibition())!)}`}
      className="mx-auto w-full max-w-sm -rotate-1"
    />
  )

  if (stage === "done") {
    return (
      <div role="status" className="flex flex-col gap-8 text-center motion-safe:animate-in motion-safe:fade-in">
        <div>
          <h2 className="text-3xl font-semibold tracking-tight">Thank you for visiting</h2>
          <p className="mt-2 text-muted-foreground">
            Your entry was sent. We check every entry first, so it won&apos;t show up right away, and it may not be
            published.
          </p>
        </div>
        <div className="text-left motion-safe:animate-in motion-safe:duration-500 motion-safe:zoom-in-90">{card}</div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild className="h-11 px-5">
            <Link href="/map">Explore the map</Link>
          </Button>
          <Button variant="outline" className="h-11 px-5" onClick={startOver}>
            Add another entry
          </Button>
        </div>
      </div>
    )
  }

  const err = (k: string) => errors[k]?.map((text) => ({ message: text }))
  const stepHeading = (text: string) => (
    <h2 ref={heading} tabIndex={-1} className="text-3xl font-semibold tracking-tight text-balance outline-none">
      {text}
    </h2>
  )
  const skipping = (step === "photo" && !photo) || (step === "message" && !message.trim() && !!photo)

  return (
    <form onSubmit={submit} noValidate autoComplete="off" className="flex flex-col gap-6">
      <div className="flex h-8 items-center gap-3">
        {at > 0 && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => window.history.back()}>
            <ArrowLeftIcon /> Back
          </Button>
        )}
        <div className="ml-auto flex gap-1.5" role="img" aria-label={`Step ${at + 1} of ${STEPS.length}`}>
          {STEPS.map((name, i) => (
            <span key={name} className={cn("h-1 w-7 bg-muted transition-colors", i <= at && "bg-map")} />
          ))}
        </div>
      </div>

      {/* Keyed, so each step slides in: from the right going on, from the left going back. */}
      <div
        key={step}
        className={cn(
          "motion-safe:animate-in motion-safe:duration-300 motion-safe:fade-in",
          back ? "motion-safe:slide-in-from-left-6" : "motion-safe:slide-in-from-right-6",
        )}
      >
        {step === "photo" && (
          <FieldGroup>
            {stepHeading("Show us you were here")}
            <Field data-invalid={!!errors.photo}>
              <input
                ref={fileInput}
                id="photo"
                type="file"
                accept="image/*"
                className="sr-only"
                tabIndex={-1}
                aria-label="Your photo"
                disabled={busy}
                onChange={(e) => {
                  void pickPhoto(e.target.files?.[0])
                  // So picking the same photo again still counts as a change.
                  e.target.value = ""
                }}
              />
              {photo ? (
                <div className="flex flex-col gap-2">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a local preview */}
                  <img
                    src={photo.preview}
                    alt="Your photo"
                    className="max-h-96 w-full border bg-muted object-contain"
                  />
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => fileInput.current?.click()}
                    >
                      <RefreshCwIcon /> Replace
                    </Button>
                    <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => changePhoto(null)}>
                      <XIcon /> Remove
                    </Button>
                  </div>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="h-64 w-full flex-col gap-3 border-dashed text-base"
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                >
                  {stage === "preparing" ? (
                    <LoaderIcon className="size-10 animate-spin" />
                  ) : (
                    <CameraIcon className="size-10" />
                  )}
                  Take or choose a photo
                </Button>
              )}
              <FieldError errors={err("photo")} />
              <FieldDescription>
                If we publish it, your face will be visible to anyone. We remove hidden details, such as location. If
                others are in it, ask them first.
              </FieldDescription>
            </Field>
          </FieldGroup>
        )}

        {step === "message" && (
          <FieldGroup>
            {stepHeading("What stayed with you?")}
            <Field data-invalid={!!errors.message}>
              <Textarea
                aria-label="Your thoughts"
                id="message"
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value)
                  clearError("message")
                }}
                rows={8}
                maxLength={GUEST_MESSAGE_MAX}
                placeholder="A thought, a feeling, a question…"
                className="min-h-52 text-lg md:text-lg"
                aria-invalid={!!errors.message}
              />
              <FieldError errors={err("message")} />
            </Field>
          </FieldGroup>
        )}

        {step === "sign" && (
          <FieldGroup>
            {stepHeading("Sign it")}
            {card}
            <Field data-invalid={!!errors.name}>
              <FieldLabel htmlFor="name">Your name (optional)</FieldLabel>
              <Input
                id="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={GUEST_NAME_MAX}
                autoComplete="off"
                // Password managers ignore autoComplete, so they're told separately.
                data-1p-ignore
                data-lpignore="true"
                className="h-11"
                aria-invalid={!!errors.name}
              />
              <FieldDescription>If you add it, it&apos;s shown publicly with your entry.</FieldDescription>
              <FieldError errors={err("name")} />
            </Field>

            <Field data-invalid={!!errors.agreedToTerms}>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={agreed}
                  onCheckedChange={(v) => {
                    setAgreed(v === true)
                    clearError("agreedToTerms")
                  }}
                  aria-invalid={!!errors.agreedToTerms}
                />
                <span>
                  I&apos;m at least 13, everyone in my photo agreed to be shown, and VOICE may publish my entry. I agree
                  to the{" "}
                  <Link href="/terms" target="_blank" className="underline underline-offset-4">
                    terms of service
                  </Link>{" "}
                  and have seen the{" "}
                  <Link href="/privacy" target="_blank" className="underline underline-offset-4">
                    privacy policy
                  </Link>
                  .
                </span>
              </label>
              <FieldError errors={err("agreedToTerms")} />
            </Field>

            <Field data-invalid={!!errors.captcha}>
              <Turnstile
                siteKey={siteKey}
                onToken={(t) => {
                  setToken(t)
                  if (t) clearError("captcha")
                }}
                resetKey={captchaReset}
              />
              <FieldError errors={err("captcha")} />
            </Field>

            {formError && (
              <p role="alert" className="border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                {formError}
              </p>
            )}
          </FieldGroup>
        )}
      </div>

      <Button
        type="submit"
        size="lg"
        variant={skipping ? "outline" : "default"}
        disabled={busy}
        className="h-12 w-full"
      >
        {busy && stage !== "preparing" && <LoaderIcon className="animate-spin" />}
        {step === "sign" ? (
          (STAGE_TEXT[stage] ?? "Sign the guestbook")
        ) : skipping ? (
          step === "photo" ? (
            "Skip, I'd rather write"
          ) : (
            "Skip, just the photo"
          )
        ) : (
          <>
            Next <ArrowRightIcon />
          </>
        )}
      </Button>
    </form>
  )
}
