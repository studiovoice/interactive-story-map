"use client"

import {
  CheckCircle2Icon,
  CircleDashedIcon,
  FileIcon,
  ImageIcon,
  LoaderIcon,
  MapPinIcon,
  MusicIcon,
  ShieldIcon,
  TriangleAlertIcon,
  RefreshCwIcon,
  UploadIcon,
  VideoIcon,
  XIcon,
} from "lucide-react"
import Link from "next/link"
import { useRef, useState } from "react"
import { LocationPicker } from "@/components/points/location-picker"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cleanPhoto } from "@/lib/clean-photo"
import {
  webUrlSchema,
  type LngLat,
  type LocationPrecision,
  type MediaKind,
  type SourcingType,
  type TextType,
} from "@/lib/domain/schema"
import { placeNameForPin } from "@/lib/geocoding/place-name"
import type { PlaceResult } from "@/lib/geocoding/types"
import { DEFAULT_APPROX_RADIUS, DEFAULT_OBSCURED_RADIUS } from "@/lib/location"
import { uploadsEnabled } from "@/lib/storage/client"
import { PUBLIC_ACCEPT_ATTRIBUTE, PUBLIC_MIME_TYPES } from "@/lib/storage/rules"
import { startSubmission, submitPoint } from "@/lib/submissions/actions"
import type { PublicSubmission } from "@/lib/submissions/schema"
import { TERMS_SUMMARY } from "@/lib/legal/terms"
import { SOURCING_OPTIONS, TEXT_TYPE_OPTIONS } from "@/lib/points/text-options"
import { Turnstile } from "./turnstile"

const TEXT_TYPES = TEXT_TYPE_OPTIONS.map((t) =>
  // Said to the submitter: their testimony is their own.
  t.value === "testimony" ? { ...t, hint: "Your own experience, in your words" } : t,
)

const KIND_ICON: Record<MediaKind, typeof FileIcon> = {
  image: ImageIcon,
  video: VideoIcon,
  audio: MusicIcon,
  document: FileIcon,
}

/** The file picked in the browser. A photo is the cleaned copy (see `cleanPhoto`), never the original. */
type Picked = { file: File; kind: MediaKind; preview: string | null }
type Errors = Record<string, string[] | undefined>
/** The time field. `from` says who filled it in, so a photo's own time only replaces what wasn't typed. */
type When = { value: string; known: boolean; rough: boolean; from: "typed" | "photo" | "last" }
const NO_TIME: When = { value: "", known: true, rough: false, from: "typed" }
type Stage = "idle" | "preparing" | "checking" | "uploading" | "saving" | "done"

/**
 * The public submission form. Anonymous: no name or email. Files stay in the browser until the
 * visitor sends the form; then the server checks the captcha and rate limit, the files upload
 * straight to storage, and the submission is saved for screening.
 */
export function SubmissionForm({
  siteKey,
  cleansFiles,
}: {
  siteKey: string
  /**
   * Hidden data is removed from uploaded files (see lib/jobs/config.ts). When not, the form warns about it.
   * Photos are cleaned here in the browser either way.
   */
  cleansFiles: boolean
}) {
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [textType, setTextType] = useState<TextType>("description")
  const [location, setLocation] = useState<LngLat | null>(null)
  const [precision, setPrecision] = useState<LocationPrecision>("exact")
  /** The last place picked from search; its name is kept only if the pin stays there. */
  const [searchedPlace, setSearchedPlace] = useState<PlaceResult | null>(null)
  const [when, setWhen] = useState<When>(NO_TIME)
  /** Sending another from the last one's place: the pin and time were kept. */
  const [samePlace, setSamePlace] = useState(false)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [sourcing, setSourcing] = useState<SourcingType | null>(null)
  const [sourceUrl, setSourceUrl] = useState("")
  const [textSourceUrl, setTextSourceUrl] = useState("")
  const [agreed, setAgreed] = useState(false)
  const [token, setToken] = useState<string | null>(null)
  const [captchaReset, setCaptchaReset] = useState(0)
  const [errors, setErrors] = useState<Errors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [stage, setStage] = useState<Stage>("idle")
  const fileInput = useRef<HTMLInputElement>(null)

  const radius =
    precision === "exact" ? null : precision === "obscured" ? DEFAULT_OBSCURED_RADIUS : DEFAULT_APPROX_RADIUS
  const busy = stage !== "idle" && stage !== "done"

  /** Picks the one file, replacing any picked before. A photo is cleaned first. */
  async function pickFile(file: File | undefined) {
    if (!file) return
    if (!PUBLIC_MIME_TYPES.includes(file.type)) {
      setErrors((e) => ({
        ...e,
        media: [`${file.name} can't be sent here. Add a photo, video, audio or plain text file.`],
      }))
      return
    }
    const kind = kindOf(file.type)
    let toSend = file
    if (kind === "image") {
      setStage("preparing")
      const blob = await cleanPhoto(file)
      setStage("idle")
      if (!blob) {
        setErrors((e) => ({
          ...e,
          media: [`${file.name} can't be opened here. Try another photo, or a screenshot of it.`],
        }))
        return
      }
      toSend = new File([blob], `${file.name.replace(/\.[^.]*$/, "") || "photo"}.jpg`, { type: blob.type })
      // Fill in the time from the photo, for the visitor to check. Only the original has it.
      void fillTimeFromPhoto(file)
    }
    setErrors((e) => ({ ...e, media: undefined }))
    if (picked?.preview) URL.revokeObjectURL(picked.preview)
    setPicked({ file: toSend, kind, preview: kind === "image" ? URL.createObjectURL(toSend) : null })
  }

  async function fillTimeFromPhoto(file: File) {
    const taken = await photoTime(file)
    if (!taken) return
    setWhen((w) => {
      if (w.value && w.from === "typed") return w
      return { value: taken, known: true, rough: w.from === "last" ? false : w.rough, from: "photo" }
    })
  }

  function removeFile() {
    if (picked?.preview) URL.revokeObjectURL(picked.preview)
    setPicked(null)
    setSourcing(null)
    setSourceUrl("")
  }

  /** Where the file came from, and its link (only for a file found online). */
  function fileSource(): { sourcingType?: SourcingType; sourceUrl?: string } {
    const link = sourcing === "online" ? sourceUrl.trim() : undefined
    return { sourcingType: sourcing ?? undefined, sourceUrl: link || undefined }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const missing: Errors = {}
    if (!title.trim()) missing.title = ["Give it a short title"]
    if (!location) missing.location = ["Put a pin on the map"]
    if (!agreed) missing.agreedToTerms = ["Agree to the terms to send your submission"]
    if (!token) missing.captcha = ["Complete the check that you're a person"]
    const badLink = (link: string | undefined) => !!link && !webUrlSchema.safeParse(link).success
    const linkError = ["Enter a web address starting with http:// or https://"]
    if (textType === "quote" && badLink(textSourceUrl.trim())) missing.textSourceUrl = linkError
    if (picked && badLink(fileSource().sourceUrl)) missing.sourceUrl = linkError
    setErrors(missing)
    setFormError(null)
    if (Object.keys(missing).length) return

    // 1. Captcha, rate limit and file checks; presigned uploads.
    setStage("checking")
    const started = await startSubmission({
      captchaToken: token!,
      files: picked ? [{ fileName: picked.file.name, mimeType: picked.file.type, size: picked.file.size }] : [],
    })
    // The token is used up either way.
    setCaptchaReset((n) => n + 1)
    if (!started.ok) return fail(started.error, started.fieldErrors)

    // 2. Upload straight to storage.
    const [upload] = started.data.uploads
    if (upload && picked) {
      setStage("uploading")
      try {
        const res = await fetch(upload.upload.url, {
          method: upload.upload.method,
          headers: upload.upload.headers,
          body: picked.file,
        })
        if (!res.ok) throw new Error(`Upload failed with ${res.status}`)
      } catch (err) {
        console.error(err)
        return fail("Your file didn't upload. Check your connection and send the form again.")
      }
    }

    // 3. Save.
    setStage("saving")
    const input: PublicSubmission = {
      title,
      description,
      textType,
      location: location!,
      locationPrecision: precision,
      locationRadiusM: radius,
      placeName: placeNameForPin(searchedPlace, location, precision === "obscured" ? radius : null),
      capturedAt: when.known && when.value ? when.value : null,
      timePrecision: when.rough ? "approximate" : "exact",
      issueIds: [], // curators set these when they review it
      textSourceUrl: textType === "quote" ? textSourceUrl.trim() || null : null,
      media: upload
        ? [{ id: upload.asset.id, kind: upload.asset.kind, storageKey: upload.asset.storageKey, ...fileSource() }]
        : [],
      agreedToTerms: true,
    }
    const saved = await submitPoint(started.data.ticket, input)
    if (!saved.ok) return fail(saved.error, saved.fieldErrors)
    setStage("done")
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  function fail(message: string, fieldErrors?: Errors) {
    setStage("idle")
    if (fieldErrors && Object.keys(fieldErrors).length) setErrors(fieldErrors)
    setFormError(message)
  }

  /** An empty form again. `keepPlace` keeps the pin, how it's shown, and the time. */
  function reset(keepPlace: boolean) {
    if (picked?.preview) URL.revokeObjectURL(picked.preview)
    setTitle("")
    setDescription("")
    setSamePlace(keepPlace)
    if (keepPlace) {
      setWhen((w) => ({ ...w, from: "last" }))
    } else {
      setLocation(null)
      setSearchedPlace(null)
      setWhen(NO_TIME)
    }
    setPicked(null)
    setSourcing(null)
    setSourceUrl("")
    setTextSourceUrl("")
    setAgreed(false)
    setErrors({})
    setFormError(null)
    setStage("idle")
  }

  if (stage === "done") {
    return (
      <div className="flex flex-col items-center gap-4 rounded-xl border p-8 text-center">
        <CheckCircle2Icon className="size-10 text-primary" aria-hidden />
        <h2 className="text-xl font-semibold">Thank you</h2>
        <p className="max-w-md text-muted-foreground">
          Your submission was sent. We check every submission before it&apos;s used, so it won&apos;t appear on the map
          right away, and it may not be published.
        </p>
        <p className="max-w-md text-muted-foreground">
          Have another photo, recording or story from here? We&apos;ll keep the place and time for you.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={() => reset(true)}>Send another from this place</Button>
          <Button variant="outline" onClick={() => reset(false)}>
            Send one from somewhere else
          </Button>
          <Button asChild variant="ghost">
            <Link href="/map">Back to the map</Link>
          </Button>
        </div>
      </div>
    )
  }

  const err = (k: string) => errors[k]?.map((message) => ({ message }))

  return (
    <form onSubmit={submit} className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" noValidate>
      <FieldGroup>
        <Field data-invalid={!!errors.location}>
          <FieldLabel>Where was it?</FieldLabel>
          <FieldDescription>
            {samePlace
              ? "Same place as your last one. Drag the pin if this was somewhere else."
              : "Search for a place or click the map, then drag the pin to the spot."}
          </FieldDescription>
          <LocationPicker
            value={location}
            onChange={(v) => {
              setLocation(v)
              setErrors((errs) => ({ ...errs, location: undefined }))
            }}
            // No place name field: a searched place's name is kept for curators (see placeNameForPin).
            onPlacePicked={setSearchedPlace}
            invalid={!!errors.location}
            radiusM={radius}
          />
          <FieldError errors={err("location")} />
        </Field>
        <FieldSet>
          <FieldLegend variant="label">Is the pin on the exact spot?</FieldLegend>
          <ToggleGroup
            type="single"
            variant="outline"
            value={precision}
            onValueChange={(v) => v && setPrecision(v as LocationPrecision)}
            className="w-full flex-wrap"
          >
            <ToggleGroupItem value="exact" className="flex-1">
              <MapPinIcon /> Yes, it&apos;s exact
            </ToggleGroupItem>
            <ToggleGroupItem value="approximate" className="flex-1">
              <CircleDashedIcon /> I&apos;m not sure
            </ToggleGroupItem>
            <ToggleGroupItem value="obscured" className="flex-1">
              <ShieldIcon /> Hide the exact spot
            </ToggleGroupItem>
          </ToggleGroup>
          <FieldDescription>
            {precision === "obscured"
              ? "To protect people: shown as an area about 1 km across. We only keep a shifted spot and the general area, never the exact place."
              : precision === "approximate"
                ? "Shown as an area about 200 m across with your pin at the centre. We keep the pin, so if anyone could be at risk, hide the exact spot instead."
                : "Shown exactly where the pin is. If that could put anyone at risk, hide the exact spot instead."}
          </FieldDescription>
        </FieldSet>
        <FieldSet>
          <FieldLegend variant="label">When was it?</FieldLegend>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Input
              type="datetime-local"
              aria-label="Date and time"
              value={when.value}
              onChange={(e) => {
                const { value } = e.target
                setWhen((w) => ({ ...w, value, from: "typed" }))
              }}
              disabled={!when.known}
              aria-invalid={!!errors.capturedAt}
              className="w-auto"
            />
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={!when.known} onCheckedChange={(v) => setWhen((w) => ({ ...w, known: v !== true }))} />{" "}
              I don&apos;t know
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={when.rough}
                onCheckedChange={(v) => setWhen((w) => ({ ...w, rough: v === true }))}
                disabled={!when.known}
              />
              Roughly
            </label>
          </div>
          <FieldDescription>
            {when.from === "photo"
              ? "Filled in from your photo. Please check it's right."
              : when.from === "last" && when.known && when.value
                ? "Same time as your last one. Change it if this was at another time."
                : "Local time where it happened."}
          </FieldDescription>
          <FieldError errors={err("capturedAt")} />
        </FieldSet>
      </FieldGroup>

      <FieldGroup>
        <Field data-invalid={!!errors.title}>
          <FieldLabel htmlFor="title">Title</FieldLabel>
          <Input
            id="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Crowd fills the bridge"
            maxLength={200}
            aria-invalid={!!errors.title}
          />
          <FieldError errors={err("title")} />
        </Field>
        <FieldSet>
          <FieldLegend variant="label">What are you sharing?</FieldLegend>
          <ToggleGroup
            type="single"
            variant="outline"
            value={textType}
            onValueChange={(v) => v && setTextType(v as TextType)}
            className="w-full flex-wrap"
          >
            {TEXT_TYPES.map((t) => (
              <ToggleGroupItem key={t.value} value={t.value} className="flex-1">
                {t.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <FieldDescription>{TEXT_TYPES.find((t) => t.value === textType)?.hint}</FieldDescription>
        </FieldSet>
        <Field data-invalid={!!errors.description}>
          <FieldLabel htmlFor="description">
            {textType === "description" ? "What happened?" : textType === "testimony" ? "Your story" : "The quote"}
          </FieldLabel>
          <Textarea
            id="description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={5}
            maxLength={5000}
            aria-invalid={!!errors.description}
          />
          <FieldDescription>Please leave out names, addresses and phone numbers.</FieldDescription>
          <FieldError errors={err("description")} />
        </Field>
        {textType === "quote" && (
          <Field data-invalid={!!errors.textSourceUrl}>
            <FieldLabel htmlFor="text-source-url">Where is the quote from? (optional link)</FieldLabel>
            <Input
              id="text-source-url"
              type="url"
              value={textSourceUrl}
              onChange={(e) => setTextSourceUrl(e.target.value)}
              placeholder="https://…"
              aria-invalid={!!errors.textSourceUrl}
            />
            <FieldError errors={err("textSourceUrl")} />
          </Field>
        )}

        <FieldSet data-invalid={!!errors.media}>
          <FieldLegend variant="label">A photo, video, recording or text file (optional)</FieldLegend>
          {uploadsEnabled ? (
            <>
              <input
                ref={fileInput}
                type="file"
                accept={PUBLIC_ACCEPT_ATTRIBUTE}
                className="hidden"
                onChange={(e) => {
                  void pickFile(e.target.files?.[0])
                  e.target.value = ""
                }}
              />
              {picked ? (
                <div className="flex items-center gap-3 rounded-md border p-2">
                  <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-md bg-muted text-muted-foreground">
                    {picked.preview ? (
                      // eslint-disable-next-line @next/next/no-img-element -- a local preview (blob: URL)
                      <img src={picked.preview} alt="" className="size-full object-cover" />
                    ) : (
                      <PickedIcon kind={picked.kind} />
                    )}
                  </div>
                  <span className="min-w-0 flex-1 truncate text-sm" title={picked.file.name}>
                    {picked.file.name}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => fileInput.current?.click()}
                  >
                    {stage === "preparing" ? (
                      <>
                        <LoaderIcon className="animate-spin" /> Preparing…
                      </>
                    ) : (
                      <>
                        <RefreshCwIcon /> Replace
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`Remove ${picked.file.name}`}
                    disabled={busy}
                    onClick={removeFile}
                  >
                    <XIcon />
                  </Button>
                </div>
              ) : (
                <div>
                  <Button type="button" variant="outline" disabled={busy} onClick={() => fileInput.current?.click()}>
                    {stage === "preparing" ? (
                      <>
                        <LoaderIcon className="animate-spin" /> Preparing your photo…
                      </>
                    ) : (
                      <>
                        <UploadIcon /> Add a file
                      </>
                    )}
                  </Button>
                </div>
              )}
              <FieldDescription>
                One file per submission. To share more, send this one first, then add another from the same place.
                {cleansFiles
                  ? " We remove hidden information such as GPS coordinates before anyone sees it."
                  : " Hidden information such as GPS coordinates is removed from photos before they're uploaded."}
              </FieldDescription>
              {!cleansFiles && (!picked || picked.kind === "image") && (
                <FieldDescription>We don&apos;t blur faces, or clean videos and recordings yet.</FieldDescription>
              )}
              {!cleansFiles && (picked?.kind === "video" || picked?.kind === "audio") && (
                <p role="note" className="flex gap-2 border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
                  <TriangleAlertIcon
                    className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
                    aria-hidden
                  />
                  <span>
                    We don&apos;t remove hidden details from videos and recordings or blur faces yet. If yours is
                    published, people may be able to see where it was taken, even if you hide the exact spot.
                  </span>
                </p>
              )}
              <FieldError errors={err("media")} />
            </>
          ) : (
            <FieldDescription>File uploads aren&apos;t available right now.</FieldDescription>
          )}
        </FieldSet>

        {picked && (
          <FieldSet>
            <FieldLegend variant="label">Where is the file from?</FieldLegend>
            <ToggleGroup
              type="single"
              variant="outline"
              value={sourcing ?? ""}
              onValueChange={(v) => setSourcing((v || null) as SourcingType | null)}
              className="w-full flex-wrap"
            >
              {SOURCING_OPTIONS.map((s) => (
                <ToggleGroupItem key={s.value} value={s.value} className="flex-1">
                  {s.publicLabel}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {sourcing === "online" && (
              <Field data-invalid={!!errors.sourceUrl}>
                <FieldLabel htmlFor="source-url">Where did you find it? (optional link)</FieldLabel>
                <Input
                  id="source-url"
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://…"
                  aria-invalid={!!errors.sourceUrl}
                />
                <FieldError errors={err("sourceUrl")} />
              </Field>
            )}
          </FieldSet>
        )}

        <Field data-invalid={!!errors.agreedToTerms}>
          <div className="rounded-lg border bg-muted/40 p-4 text-sm">
            <p className="mb-2 font-medium">By sending this, you confirm that:</p>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              {TERMS_SUMMARY.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox
              className="mt-0.5"
              checked={agreed}
              onCheckedChange={(v) => setAgreed(v === true)}
              aria-invalid={!!errors.agreedToTerms}
            />
            <span>
              I agree to the{" "}
              <Link href="/terms" target="_blank" className="underline underline-offset-4">
                terms of service
              </Link>
              . The{" "}
              <Link href="/privacy" target="_blank" className="underline underline-offset-4">
                privacy policy
              </Link>{" "}
              says what we keep.
            </span>
          </label>
          <FieldError errors={err("agreedToTerms")} />
        </Field>

        <Field data-invalid={!!errors.captcha}>
          <Turnstile siteKey={siteKey} onToken={setToken} resetKey={captchaReset} />
          <FieldError errors={err("captcha")} />
        </Field>

        {formError && (
          <p
            role="alert"
            className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          >
            {formError}
          </p>
        )}

        <div>
          <Button type="submit" size="lg" disabled={busy}>
            {busy && stage !== "preparing" && <LoaderIcon className="animate-spin" />}
            {stage === "checking"
              ? "Checking…"
              : stage === "uploading"
                ? "Uploading…"
                : stage === "saving"
                  ? "Sending…"
                  : "Send submission"}
          </Button>
        </div>
      </FieldGroup>
    </form>
  )
}

function PickedIcon({ kind }: { kind: MediaKind }) {
  const Icon = KIND_ICON[kind]
  return <Icon className="size-6" />
}

function kindOf(mime: string): MediaKind {
  if (mime.startsWith("image/")) return "image"
  if (mime.startsWith("video/")) return "video"
  if (mime.startsWith("audio/")) return "audio"
  return "document"
}

/**
 * When a photo was taken, from its EXIF data, as local wall-clock time ("YYYY-MM-DDTHH:mm"), or
 * null. Read in the browser only: the uploaded copy doesn't have it (see `cleanPhoto`).
 */
async function photoTime(file: File): Promise<string | null> {
  try {
    const { parse } = await import("exifr")
    const data = (await parse(file, { pick: ["DateTimeOriginal", "CreateDate"] })) as
      { DateTimeOriginal?: Date; CreateDate?: Date } | undefined
    const d = data?.DateTimeOriginal ?? data?.CreateDate
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) return null
    const pad = (n: number) => String(n).padStart(2, "0")
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
  } catch {
    return null
  }
}
