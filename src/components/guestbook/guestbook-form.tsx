"use client"

import { CameraIcon, CheckCircle2Icon, LoaderIcon, RefreshCwIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { useRef, useState } from "react"
import { Turnstile } from "@/components/submit/turnstile"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { cleanPhoto } from "@/lib/clean-photo"
import { uploadsEnabled } from "@/lib/storage/client"
import { startGuestbookEntry, submitGuestbookEntry } from "@/lib/submissions/actions"
import { GUEST_MESSAGE_MAX, GUEST_NAME_MAX } from "@/lib/submissions/schema"

type Errors = Record<string, string[] | undefined>
type Stage = "idle" | "preparing" | "checking" | "uploading" | "saving" | "done"

const STAGE_TEXT: Partial<Record<Stage, string>> = {
  checking: "Checking…",
  uploading: "Uploading…",
  saving: "Sending…",
}

/** The guestbook: a photo, a message or both, and a name if they like. Works like the Share form, but shorter. */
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
  const busy = stage !== "idle" && stage !== "done"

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
    const missing: Errors = {}
    if (!photo && !message.trim()) missing.message = ["Add a photo or write something"]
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
    changePhoto(null)
    setMessage("")
    setName("")
    setAgreed(false)
    setStage("done")
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  if (stage === "done") {
    return (
      <div role="status" className="flex flex-col items-center gap-4 border p-8 text-center">
        <CheckCircle2Icon className="size-10 text-primary" aria-hidden />
        <h2 className="text-xl font-semibold">Thank you for visiting</h2>
        <p className="max-w-md text-muted-foreground">
          Your entry was sent. We check every entry first, so it won&apos;t show up right away, and it may not be
          published.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link href="/map">Explore the map</Link>
          </Button>
          <Button variant="outline" onClick={() => setStage("idle")}>
            Add another entry
          </Button>
        </div>
      </div>
    )
  }

  const err = (k: string) => errors[k]?.map((text) => ({ message: text }))

  return (
    <form onSubmit={submit} noValidate>
      <FieldGroup>
        {uploadsEnabled && <p className="font-medium">Add a photo, your thoughts, or both.</p>}
        {uploadsEnabled && (
          <Field data-invalid={!!errors.photo}>
            <FieldLabel htmlFor="photo">A photo of you at the exhibition</FieldLabel>
            <input
              ref={fileInput}
              id="photo"
              type="file"
              accept="image/*"
              className="sr-only"
              tabIndex={-1}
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
                <img src={photo.preview} alt="Your photo" className="max-h-96 w-full border bg-muted object-contain" />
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
                className="h-28 w-full flex-col gap-2 border-dashed"
                disabled={busy}
                onClick={() => fileInput.current?.click()}
              >
                {stage === "preparing" ? (
                  <LoaderIcon className="size-6 animate-spin" />
                ) : (
                  <CameraIcon className="size-6" />
                )}
                Take or choose a photo
              </Button>
            )}
            <FieldDescription>
              If we publish it, your face will be visible to anyone. We remove hidden details, such as location. If
              others are in it, ask them first.
            </FieldDescription>
            <FieldError errors={err("photo")} />
          </Field>
        )}

        <Field data-invalid={!!errors.message}>
          <FieldLabel htmlFor="message">Your thoughts</FieldLabel>
          <Textarea
            id="message"
            value={message}
            onChange={(e) => {
              setMessage(e.target.value)
              clearError("message")
            }}
            rows={5}
            maxLength={GUEST_MESSAGE_MAX}
            placeholder="What stayed with you?"
            aria-invalid={!!errors.message}
          />
          <FieldError errors={err("message")} />
        </Field>

        <Field data-invalid={!!errors.name}>
          <FieldLabel htmlFor="name">Your name (optional)</FieldLabel>
          <Input
            id="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={GUEST_NAME_MAX}
            autoComplete="given-name"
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
              I&apos;m at least 13, everyone in my photo agreed to be shown, and VOICE may publish my entry. I agree to
              the{" "}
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

        <Button type="submit" size="lg" disabled={busy} className="h-11 w-full">
          {busy && <LoaderIcon className="animate-spin" />}
          {STAGE_TEXT[stage] ?? "Sign the guestbook"}
        </Button>
      </FieldGroup>
    </form>
  )
}
