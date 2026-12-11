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
import { TERMS_SUMMARY } from "@/lib/submissions/terms"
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

/** The file picked in the browser. */
type Picked = { file: File; kind: MediaKind; preview: string | null }
type Errors = Record<string, string[] | undefined>
type Stage = "idle" | "checking" | "uploading" | "saving" | "done"

/**
 * The public submission form. Anonymous: no name or email. Files stay in the browser until the
 * visitor sends the form; then the server checks the captcha and rate limit, the files upload
 * straight to storage, and the submission is saved for screening.
 */
export function SubmissionForm({ siteKey }: { siteKey: string }) {
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [textType, setTextType] = useState<TextType>("description")
  const [location, setLocation] = useState<LngLat | null>(null)
  const [precision, setPrecision] = useState<LocationPrecision>("exact")
  /** The last place picked from search; its name is kept only if the pin stays there. */
  const [searchedPlace, setSearchedPlace] = useState<PlaceResult | null>(null)
  const [timeKnown, setTimeKnown] = useState(true)
  const [capturedAt, setCapturedAt] = useState("")
  const [timeFromPhoto, setTimeFromPhoto] = useState(false)
  const [approximate, setApproximate] = useState(false)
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

  /** Picks the one file, replacing any picked before. */
  function pickFile(file: File | undefined) {
    if (!file) return
    if (!PUBLIC_MIME_TYPES.includes(file.type)) {
      setErrors((e) => ({
        ...e,
        media: [`${file.name} can't be sent here. Add a photo, video, audio or plain text file.`],
      }))
      return
    }
    setErrors((e) => ({ ...e, media: undefined }))
    if (picked?.preview) URL.revokeObjectURL(picked.preview)
    const kind = kindOf(file.type)
    setPicked({ file, kind, preview: kind === "image" ? URL.createObjectURL(file) : null })
    // Fill in the time from the photo, for the visitor to check.
    if (kind === "image" && !capturedAt) void fillTimeFromPhoto(file)
  }

  async function fillTimeFromPhoto(file: File) {
    const when = await photoTime(file)
    if (!when) return
    setCapturedAt((current) => current || when)
    setTimeKnown(true)
    setTimeFromPhoto(true)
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
      // Curators set the language and topics when they review it.
      language: null,
      location: location!,
      locationPrecision: precision,
      locationRadiusM: radius,
      placeName: placeNameForPin(searchedPlace, location, precision === "obscured" ? radius : null),
      capturedAt: timeKnown && capturedAt ? capturedAt : null,
      timePrecision: approximate ? "approximate" : "exact",
      issueIds: [],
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

  function reset() {
    if (picked?.preview) URL.revokeObjectURL(picked.preview)
    setTitle("")
    setDescription("")
    setLocation(null)
    setSearchedPlace(null)
    setCapturedAt("")
    setTimeFromPhoto(false)
    setApproximate(false)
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
        <div className="flex gap-2">
          <Button onClick={reset}>Send another</Button>
          <Button asChild variant="outline">
            <Link href="/">Back to the map</Link>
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
          <FieldDescription>Search for a place or click the map, then drag the pin to the spot.</FieldDescription>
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
            showCoordinates={false}
          />
          <FieldError errors={err("location")} />
        </Field>
        <FieldSet>
          <FieldLegend variant="label">How should the spot be shown?</FieldLegend>
          <ToggleGroup
            type="single"
            variant="outline"
            value={precision}
            onValueChange={(v) => v && setPrecision(v as LocationPrecision)}
            className="w-full flex-wrap"
          >
            <ToggleGroupItem value="exact" className="flex-1">
              <MapPinIcon /> Exact spot
            </ToggleGroupItem>
            <ToggleGroupItem value="approximate" className="flex-1">
              <CircleDashedIcon /> Roughly here
            </ToggleGroupItem>
            <ToggleGroupItem value="obscured" className="flex-1">
              <ShieldIcon /> Hide the exact spot
            </ToggleGroupItem>
          </ToggleGroup>
          <FieldDescription>
            {precision === "obscured"
              ? "For safety: we only keep a shifted spot and the general area, never the exact place."
              : precision === "approximate"
                ? "For when you're not sure exactly where: shown as an area about 200 m across."
                : "Shown exactly where the pin is."}
          </FieldDescription>
        </FieldSet>
        <FieldSet>
          <FieldLegend variant="label">When was it?</FieldLegend>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Input
              type="datetime-local"
              aria-label="Date and time"
              value={capturedAt}
              onChange={(e) => {
                setCapturedAt(e.target.value)
                setTimeFromPhoto(false)
              }}
              disabled={!timeKnown}
              aria-invalid={!!errors.capturedAt}
              className="w-auto"
            />
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={!timeKnown} onCheckedChange={(v) => setTimeKnown(v !== true)} /> I don&apos;t know
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={approximate}
                onCheckedChange={(v) => setApproximate(v === true)}
                disabled={!timeKnown}
              />
              Roughly
            </label>
          </div>
          <FieldDescription>
            {timeFromPhoto ? "Filled in from your photo. Please check it's right." : "Local time where it happened."}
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
                  pickFile(e.target.files?.[0])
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
                    <RefreshCwIcon /> Replace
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
                    <UploadIcon /> Add a file
                  </Button>
                </div>
              )}
              <FieldDescription>
                One file per submission: pick the one that shows it best. To share more, send another submission. We
                remove hidden information such as GPS coordinates before anyone sees it.
              </FieldDescription>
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
                submission terms
              </Link>
              .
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
            {busy && <LoaderIcon className="animate-spin" />}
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
 * null. Read in the browser only; the file is uploaded as it is (metadata is stripped on the server).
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
