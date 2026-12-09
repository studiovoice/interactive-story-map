"use client"

import {
  CircleDashedIcon,
  CloudIcon,
  LoaderIcon,
  MapPinIcon,
  PlusIcon,
  ShieldIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react"
import { nanoid } from "nanoid"
import { useRouter } from "next/navigation"
import { useRef, useState, useTransition } from "react"
import { toast } from "sonner"
import { ConfirmDelete } from "@/components/confirm-delete"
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { createMediaUpload, createPoint, deletePoint, updatePoint } from "@/lib/actions"
import { newId } from "@/lib/ids"
import {
  mediaKinds,
  type LngLat,
  type LocationPrecision,
  type MapPoint,
  type MediaAsset,
  type MediaKind,
  type Point,
  type PointInput,
  type SourcingType,
  NO_PLACE,
  type TextType,
} from "@/lib/domain/schema"
import {
  DEFAULT_APPROX_RADIUS,
  DEFAULT_OBSCURED_RADIUS,
  formatMeters,
  MIN_OBSCURED_RADIUS,
  RADIUS_PRESETS,
} from "@/lib/location"
import { LANGUAGE_OPTIONS, languageName, SOURCING_OPTIONS, TEXT_TYPE_OPTIONS } from "@/lib/points/text-options"
import { uploadsEnabled } from "@/lib/storage/client"
import { ACCEPT_ATTRIBUTE } from "@/lib/storage/rules"
import { LocationPicker } from "./location-picker"
import { IssuePicker, SpaceTypeSelect, type Vocab } from "./label-fields"
import { PointMedia } from "./point-media"

const placeOf = ({ neighbourhood, city, region, country, countryCode }: Point) => ({
  neighbourhood,
  city,
  region,
  country,
  countryCode,
})

const MEDIA_LABEL: Record<MediaKind, string> = { image: "Image", video: "Video", audio: "Audio", document: "Document" }

/** `localName`: the picked file's name, shown in the form so rows can be told apart. Never saved. */
type MediaRow = MediaAsset & { durationText?: string; localName?: string }

/** Length of a video/audio file in whole seconds, read from its metadata in the browser. */
function readDuration(file: File, kind: "video" | "audio"): Promise<number | undefined> {
  return new Promise((resolve) => {
    const el = document.createElement(kind)
    const url = URL.createObjectURL(file)
    const done = (value?: number) => {
      clearTimeout(timer)
      URL.revokeObjectURL(url)
      resolve(value)
    }
    const timer = setTimeout(() => done(), 10_000)
    el.preload = "metadata"
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? Math.round(el.duration) : undefined)
    el.onerror = () => done()
    el.src = url
  })
}

export function PointForm({
  point,
  context,
  initialLocation,
  vocab,
}: {
  point?: Point
  /** Issues and space types to label with. */
  vocab: Vocab
  /** Other points, shown faintly on the location map. */
  context: MapPoint[]
  initialLocation?: LngLat | null
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [errors, setErrors] = useState<Record<string, string[]>>({})

  const [title, setTitle] = useState(point?.title ?? "")
  const [description, setDescription] = useState(point?.description ?? "")
  const [location, setLocation] = useState<LngLat | null>(point?.location ?? initialLocation ?? null)
  const [precision, setPrecision] = useState<LocationPrecision>(point?.locationPrecision ?? "exact")
  const [radius, setRadius] = useState<number>(point?.locationRadiusM ?? DEFAULT_APPROX_RADIUS)

  function changePrecision(v: LocationPrecision) {
    setPrecision(v)
    if (v === "obscured" && radius < MIN_OBSCURED_RADIUS) setRadius(DEFAULT_OBSCURED_RADIUS)
  }
  const [placeName, setPlaceName] = useState(point?.placeName ?? "")
  const [timeKnown, setTimeKnown] = useState(point ? point.capturedAt !== null : true)
  const [capturedAt, setCapturedAt] = useState(point?.capturedAt?.slice(0, 16) ?? "")
  const [approximate, setApproximate] = useState(point?.timePrecision === "approximate")
  const [tags, setTags] = useState(point?.tags.join(", ") ?? "")
  const [issueIds, setIssueIds] = useState(point?.issueIds ?? [])
  const [contributor, setContributor] = useState(point?.contributor ?? "")
  const [media, setMedia] = useState<MediaRow[]>(
    point?.media.map((m) => ({ ...m, durationText: m.durationSec?.toString() })) ?? [],
  )
  const fileInput = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState<{ id: string; name: string }[]>([])

  /** Upload straight to the bucket: ask the server for a presigned PUT, then send the file. */
  async function uploadFiles(files: File[]) {
    for (const file of files) {
      const tempId = nanoid() // only keys the "Uploading…" row; never saved
      setUploading((u) => [...u, { id: tempId, name: file.name }])
      try {
        const res = await createMediaUpload({ fileName: file.name, mimeType: file.type, size: file.size })
        if (!res.ok) {
          toast.error(res.error)
          continue
        }
        const { asset, upload } = res.data
        const put = await fetch(upload.url, { method: upload.method, headers: upload.headers, body: file })
        if (!put.ok) throw new Error(`Upload failed with ${put.status}`)
        const durationSec =
          asset.kind === "video" || asset.kind === "audio" ? await readDuration(file, asset.kind) : undefined
        setMedia((rows) => [
          ...rows,
          { ...asset, localName: file.name, durationSec, durationText: durationSec?.toString() },
        ])
      } catch (err) {
        console.error(err)
        toast.error(`Couldn't upload “${file.name}”. Please try again.`)
      } finally {
        setUploading((u) => u.filter((x) => x.id !== tempId))
      }
    }
  }

  const [textType, setTextType] = useState<TextType>(point?.textType ?? "description")
  const [language, setLanguage] = useState(point?.language ?? "")
  const [textSourceUrl, setTextSourceUrl] = useState(point?.textSourceUrl ?? "")
  // The same fields the public form fills (see lib/points/text-options.ts).
  const kept = {
    textType,
    language: language || null,
    textSourceUrl: textSourceUrl.trim() || null,
  } satisfies Partial<PointInput>

  const draftPoint: Point = {
    id: point?.id ?? "preview",
    title,
    description,
    location: location ?? [0, 0],
    locationPrecision: precision,
    locationRadiusM: precision === "exact" ? null : radius,
    placeName,
    capturedAt: timeKnown && capturedAt ? capturedAt : null,
    timePrecision: approximate ? "approximate" : "exact",
    tags: [],
    issueIds,
    contributor,
    media: media.filter((m) => m.url || m.storageKey),
    ...kept,
    // Area names come from the server after saving; the preview keeps the current ones.
    ...NO_PLACE,
    ...(point && placeOf(point)),
    placeGeocodedAt: point?.placeGeocodedAt ?? null,
    source: point?.source ?? "staff",
    createdBy: point?.createdBy ?? null,
    createdAt: "",
    updatedAt: "",
  }

  // "Set for all files": fills every row's source; each row can still be changed after.
  const [allSourcing, setAllSourcing] = useState<SourcingType | "none">("none")
  const [allSourceUrl, setAllSourceUrl] = useState("")
  function applySourceToAll() {
    const sourceUrl = allSourceUrl.trim() || undefined
    const sourcingType = allSourcing === "none" ? undefined : allSourcing
    setMedia((rows) => rows.map((r) => ({ ...r, sourcingType, sourceUrl })))
    toast.success(`Source set for ${media.length} files`)
  }

  function updateMedia(i: number, patch: Partial<MediaRow>) {
    setMedia((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!location) {
      setErrors({ location: ["Pick a location on the map"] })
      return
    }
    if (timeKnown && !capturedAt) {
      setErrors({ capturedAt: ["Enter when it was captured, or untick “Time recorded”"] })
      return
    }
    const input: PointInput = {
      ...kept,
      title,
      description,
      location,
      locationPrecision: precision,
      locationRadiusM: precision === "exact" ? null : radius,
      placeName,
      capturedAt: timeKnown ? capturedAt : null,
      timePrecision: approximate ? "approximate" : "exact",
      tags: [
        ...new Set(
          tags
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
        ),
      ],
      issueIds,
      contributor,
      media: media
        .filter((m) => (m.source === "storage" ? m.storageKey : m.url?.trim() || m.fileName?.trim()))
        // eslint-disable-next-line @typescript-eslint/no-unused-vars -- localName is form-only, never sent
        .map(({ durationText, localName, ...m }) => ({
          ...m,
          url: m.url?.trim() || undefined,
          fileName: m.fileName?.trim() || undefined,
          sourceUrl: m.sourceUrl?.trim() || undefined,
          durationSec: durationText && Number.isFinite(+durationText) ? +durationText : undefined,
        })),
    }
    start(async () => {
      const res = point ? await updatePoint(point.id, input) : await createPoint(input)
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {})
        toast.error(res.error)
        return
      }
      setErrors({})
      toast.success(point ? "Point saved" : "Point created")
      router.push("/points")
    })
  }

  const err = (k: string) => errors[k]?.map((message) => ({ message }))

  return (
    <form onSubmit={submit} className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <FieldGroup>
        <Field data-invalid={!!errors.title}>
          <FieldLabel htmlFor="title">Title</FieldLabel>
          <Input
            id="title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="The crowd fills the central lawn"
            aria-invalid={!!errors.title}
            required
          />
          <FieldError errors={err("title")} />
        </Field>

        <Field>
          <FieldLabel htmlFor="description">Description</FieldLabel>
          <Textarea
            id="description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
            placeholder="What's happening here? Anything a viewer should know?"
          />
        </Field>

        <FieldSet>
          <FieldLegend variant="label">Text type</FieldLegend>
          <ToggleGroup
            type="single"
            variant="outline"
            value={textType}
            onValueChange={(v) => v && setTextType(v as TextType)}
            className="w-full flex-wrap"
          >
            {TEXT_TYPE_OPTIONS.map((t) => (
              <ToggleGroupItem key={t.value} value={t.value} className="flex-1">
                {t.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <FieldDescription>{TEXT_TYPE_OPTIONS.find((t) => t.value === textType)?.hint}</FieldDescription>
        </FieldSet>

        <Field>
          <FieldLabel htmlFor="language">Language</FieldLabel>
          <Select value={language || "none"} onValueChange={(v) => setLanguage(v === "none" ? "" : v)}>
            <SelectTrigger id="language" className="w-full sm:w-60">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Not specified</SelectItem>
              {LANGUAGE_OPTIONS.map(({ code, name }) => (
                <SelectItem key={code} value={code} lang={code}>
                  {name}
                </SelectItem>
              ))}
              {/* A code from a submission that isn't in the list stays selectable. */}
              {language && !LANGUAGE_OPTIONS.some((l) => l.code === language) && (
                <SelectItem value={language}>{languageName(language)}</SelectItem>
              )}
            </SelectContent>
          </Select>
          <FieldError errors={err("language")} />
        </Field>

        <Field data-invalid={!!errors.textSourceUrl}>
          <FieldLabel htmlFor="text-source-url">Text source link</FieldLabel>
          <Input
            id="text-source-url"
            type="url"
            value={textSourceUrl}
            onChange={(e) => setTextSourceUrl(e.target.value)}
            placeholder="https://…"
            aria-invalid={!!errors.textSourceUrl}
          />
          <FieldDescription>
            Where the text was found or first published, such as a quote&apos;s source.
          </FieldDescription>
          <FieldError errors={err("textSourceUrl")} />
        </Field>

        <Field>
          <FieldLabel htmlFor="contributor">Uploaded by</FieldLabel>
          <Input
            id="contributor"
            value={contributor}
            onChange={(e) => setContributor(e.target.value)}
            placeholder="Anonymous contributor"
          />
        </Field>

        <FieldSet>
          <FieldLegend variant="label">When</FieldLegend>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Input
              type="datetime-local"
              aria-label="Captured at"
              value={capturedAt}
              onChange={(e) => setCapturedAt(e.target.value)}
              disabled={!timeKnown}
              aria-invalid={!!errors.capturedAt}
              className="w-auto"
            />
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={timeKnown} onCheckedChange={(v) => setTimeKnown(v === true)} /> Time recorded
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={approximate}
                onCheckedChange={(v) => setApproximate(v === true)}
                disabled={!timeKnown}
              />
              Approximate
            </label>
          </div>
          <FieldDescription>Local time at the place. Stories order points by this.</FieldDescription>
          <FieldError errors={err("capturedAt")} />
        </FieldSet>

        <Field>
          <FieldLabel htmlFor="tags">Tags</FieldLabel>
          <Input
            id="tags"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="march, brooklyn bridge"
          />
          <FieldDescription>Separate with commas.</FieldDescription>
        </Field>

        <Field>
          <FieldLabel htmlFor="issues">Issues</FieldLabel>
          <IssuePicker id="issues" issues={vocab.issues} value={issueIds} onChange={setIssueIds} />
          <FieldDescription>What it&apos;s about. Hover one for when to use it.</FieldDescription>
        </Field>

        <FieldSet>
          <FieldLegend variant="label">Media</FieldLegend>
          <FieldDescription>
            {uploadsEnabled ? "Upload files or link to them by URL." : "Link to files by URL."} Points without media
            show a generated placeholder.
          </FieldDescription>
          <div className="flex flex-col gap-2">
            {media.length > 1 && (
              <div className="grid gap-2 rounded-lg border border-dashed p-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]">
                <Select value={allSourcing} onValueChange={(v) => setAllSourcing(v as SourcingType | "none")}>
                  <SelectTrigger className="w-full" aria-label="Where all files came from">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Source not recorded</SelectItem>
                    {SOURCING_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.staffLabel}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  type="url"
                  value={allSourceUrl}
                  onChange={(e) => setAllSourceUrl(e.target.value)}
                  placeholder="Source link (optional)"
                  aria-label="Source link for all files"
                />
                <Button type="button" variant="outline" onClick={applySourceToAll}>
                  Set for all files
                </Button>
              </div>
            )}
            {media.map((m, i) => (
              <div key={m.id} className="grid grid-cols-[7.5rem_1fr_auto] gap-2 rounded-lg border p-2">
                <Select
                  value={m.kind}
                  onValueChange={(v) => updateMedia(i, { kind: v as MediaKind })}
                  // An uploaded file's type is read from the file itself.
                  disabled={m.source === "storage"}
                >
                  <SelectTrigger className="w-full" aria-label="Media type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {mediaKinds.map((k) => (
                      <SelectItem key={k} value={k}>
                        {MEDIA_LABEL[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {m.source === "storage" ? (
                  <div className="flex min-w-0 items-center gap-2 rounded-md border bg-muted/40 px-3 text-sm text-muted-foreground">
                    <CloudIcon className="size-4 shrink-0" />
                    <span className="truncate">{m.localName ? `Uploaded: ${m.localName}` : "Uploaded file"}</span>
                  </div>
                ) : (
                  <Input
                    value={m.url ?? ""}
                    onChange={(e) => updateMedia(i, { url: e.target.value, source: "external" })}
                    placeholder="https://…"
                    aria-label="Media URL"
                    type="url"
                  />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Remove media"
                  onClick={() => setMedia((rows) => rows.filter((_, j) => j !== i))}
                >
                  <Trash2Icon />
                </Button>
                {/* Only documents show a label (as their link text); it's public, so it starts empty. */}
                {m.kind === "document" && (
                  <Input
                    className="col-span-2 col-start-2"
                    value={m.fileName ?? ""}
                    onChange={(e) => updateMedia(i, { fileName: e.target.value })}
                    placeholder="Label (optional)"
                    aria-label="Label"
                  />
                )}
                {(m.kind === "video" || m.kind === "audio") && (
                  <Input
                    className="col-span-2 col-start-2"
                    value={m.durationText ?? ""}
                    onChange={(e) => updateMedia(i, { durationText: e.target.value })}
                    placeholder="Duration in seconds (optional)"
                    aria-label="Duration in seconds"
                    inputMode="numeric"
                  />
                )}
                <SpaceTypeSelect
                  className="col-span-2 col-start-2"
                  spaceTypes={vocab.spaceTypes}
                  value={m.spaceTypeId}
                  onChange={(spaceTypeId) => updateMedia(i, { spaceTypeId })}
                  aria-label={`Space type of file ${i + 1}`}
                />
                <div className="col-span-2 col-start-2 grid gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
                  <Select
                    value={m.sourcingType ?? "none"}
                    onValueChange={(v) =>
                      updateMedia(i, { sourcingType: v === "none" ? undefined : (v as SourcingType) })
                    }
                  >
                    <SelectTrigger className="w-full" aria-label={`Where file ${i + 1} came from`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Source not recorded</SelectItem>
                      {SOURCING_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.staffLabel}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    type="url"
                    value={m.sourceUrl ?? ""}
                    onChange={(e) => updateMedia(i, { sourceUrl: e.target.value })}
                    placeholder="Source link (optional)"
                    aria-label={`Source link of file ${i + 1}`}
                  />
                </div>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setMedia((rows) => [
                    ...rows,
                    {
                      id: newId("med"),
                      kind: "image",
                      source: "external",
                    },
                  ])
                }
              >
                <PlusIcon /> Add media by URL
              </Button>
              {uploadsEnabled ? (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
                    <UploadIcon /> Upload files
                  </Button>
                  <input
                    ref={fileInput}
                    type="file"
                    multiple
                    accept={ACCEPT_ATTRIBUTE}
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? [])
                      e.target.value = "" // so picking the same file again still fires
                      void uploadFiles(files)
                    }}
                  />
                </>
              ) : (
                <Tooltip>
                  <TooltipTrigger asChild>
                    {/* span: disabled buttons don't fire pointer events for the tooltip */}
                    <span tabIndex={0}>
                      <Button type="button" variant="outline" size="sm" disabled>
                        <UploadIcon /> Upload files
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>Uploads are off. Set NEXT_PUBLIC_STORAGE_DRIVER=s3 to turn them on.</TooltipContent>
                </Tooltip>
              )}
            </div>
            {uploading.map((u) => (
              <div key={u.id} className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <LoaderIcon className="size-4 animate-spin" />
                <span className="truncate">Uploading {u.name}…</span>
              </div>
            ))}
          </div>
          <FieldDescription>Each file can record where it came from and a link to credit the source.</FieldDescription>
          <FieldError errors={err("media")} />
        </FieldSet>
      </FieldGroup>

      <div className="flex flex-col gap-6">
        <FieldGroup>
          <Field data-invalid={!!errors.location}>
            <FieldLabel>Location</FieldLabel>
            <LocationPicker
              value={location}
              onPlacePicked={(pl) => {
                if (!placeName.trim()) setPlaceName(pl.name)
              }}
              onChange={(v) => {
                setLocation(v)
                setErrors((errs) => {
                  const next = { ...errs }
                  delete next.location
                  return next
                })
              }}
              context={context.filter((p) => p.id !== point?.id)}
              invalid={!!errors.location}
              radiusM={precision === "exact" ? null : radius}
            />
            <FieldError errors={err("location")} />
          </Field>
          <FieldSet>
            <FieldLegend variant="label">How precise is the location?</FieldLegend>
            <ToggleGroup
              type="single"
              variant="outline"
              value={precision}
              onValueChange={(v) => v && changePrecision(v as LocationPrecision)}
              className="w-full flex-wrap"
            >
              <ToggleGroupItem value="exact" className="flex-1">
                <MapPinIcon /> Exact
              </ToggleGroupItem>
              <ToggleGroupItem value="approximate" className="flex-1">
                <CircleDashedIcon /> Approximate
              </ToggleGroupItem>
              <ToggleGroupItem value="obscured" className="flex-1">
                <ShieldIcon /> Hidden for privacy
              </ToggleGroupItem>
            </ToggleGroup>
            {precision !== "exact" && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm">
                  {precision === "approximate" ? "Somewhere within" : "Show an area of about"}
                </span>
                <Select value={String(radius)} onValueChange={(v) => setRadius(Number(v))}>
                  <SelectTrigger className="w-28" aria-label="Radius">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[...new Set([...RADIUS_PRESETS, radius])]
                      .filter((r) => precision !== "obscured" || r >= MIN_OBSCURED_RADIUS)
                      .sort((a, b) => a - b)
                      .map((r) => (
                        <SelectItem key={r} value={String(r)}>
                          {formatMeters(r)}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                <span className="text-sm">{precision === "approximate" ? "of the pin" : "radius"}</span>
              </div>
            )}
            <FieldDescription>
              {precision === "exact" && "The pin marks where it happened."}
              {precision === "approximate" && "Use this when the contributor isn't sure exactly where it was."}
              {precision === "obscured" &&
                "To protect the people involved, the pin is moved to a random spot inside the circle when you save, and the exact location is never stored. Moving the pin again picks a new random spot."}
            </FieldDescription>
          </FieldSet>
          <Field>
            <FieldLabel htmlFor="placeName">Place name</FieldLabel>
            <Input
              id="placeName"
              value={placeName}
              onChange={(e) => setPlaceName(e.target.value)}
              placeholder="Cadman Plaza Park"
            />
          </Field>
        </FieldGroup>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">Preview</span>
          <div className="flex gap-3 rounded-lg border p-2">
            <PointMedia point={draftPoint} className="aspect-video w-40 shrink-0 rounded-md" />
            <div className="min-w-0 text-sm">
              <div className="truncate font-medium">{title || "Untitled point"}</div>
              <div className="line-clamp-3 text-xs text-muted-foreground">{description || "No description"}</div>
            </div>
          </div>
        </div>

        <div className="mt-auto flex flex-wrap items-center gap-2 border-t pt-4">
          {point && (
            <ConfirmDelete
              title="Delete this point?"
              description={`“${point.title}” will be deleted and removed from any stories that use it.`}
              action={() => deletePoint(point.id)}
              successMessage="Point deleted"
              onDone={() => router.push("/points")}
              trigger={
                <Button type="button" variant="destructive">
                  <Trash2Icon /> Delete
                </Button>
              }
            />
          )}
          <span className="flex-1" />
          <Button type="button" variant="ghost" onClick={() => router.back()} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending || uploading.length > 0}>
            {pending ? "Saving…" : uploading.length ? "Uploading…" : point ? "Save changes" : "Create point"}
          </Button>
        </div>
      </div>
    </form>
  )
}
