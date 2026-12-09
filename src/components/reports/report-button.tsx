"use client"

import { CheckCircle2Icon, FlagIcon } from "lucide-react"
import { useId, useState, useTransition } from "react"
import { Turnstile } from "@/components/submit/turnstile"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useViewerRole } from "@/lib/auth/client"
import { REPORT_REASONS, reportReasons, type ReportReason, type ReportTarget } from "@/lib/domain/schema"
import { sendReport, type SentReport } from "@/lib/reports/actions"
import { REPORT_MAX_LENGTH, REPORT_MIN_LENGTH } from "@/lib/reports/schema"
import { turnstileSiteKey } from "@/lib/submissions/site-key"
import { cn } from "@/lib/utils"

const WHOLE = "whole"

/**
 * "Report" and its dialog, for a point or a story anyone can see. `files`: the point's files, to
 * say which one the report is about (offered when there are several).
 */
export function ReportButton({
  target,
  files = [],
  className,
  iconOnly = false,
}: {
  target: ReportTarget
  files?: { id: string; label: string }[]
  className?: string
  iconOnly?: boolean
}) {
  const [open, setOpen] = useState(false)
  const what = target.type === "point" ? "point" : "story"
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size={iconOnly ? "icon-sm" : "sm"}
          className={cn("text-muted-foreground", className)}
          aria-label={`Report this ${what}`}
          title={`Report this ${what}`}
        >
          <FlagIcon />
          {!iconOnly && "Report"}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        {/* Remounted each time it opens: a fresh form and captcha. */}
        {open && <ReportForm target={target} files={files} onClose={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function ReportForm({
  target,
  files,
  onClose,
}: {
  target: ReportTarget
  files: { id: string; label: string }[]
  onClose: () => void
}) {
  const id = useId()
  const staff = useViewerRole() !== null
  const what = target.type === "point" ? "point" : "story"
  const [reason, setReason] = useState<ReportReason | null>(null)
  const [mediaId, setMediaId] = useState(WHOLE)
  const [justification, setJustification] = useState("")
  const [token, setToken] = useState<string | null>(null)
  const [captchaReset, setCaptchaReset] = useState(0)
  const [errors, setErrors] = useState<{ form?: string; reason?: string; justification?: string }>({})
  const [sent, setSent] = useState<SentReport["status"] | null>(null)
  const [pending, startTransition] = useTransition()

  if (sent) {
    return (
      <>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CheckCircle2Icon className="size-5 text-primary" aria-hidden />
            {sent === "duplicate" ? "You've already reported this" : "Thank you for telling us"}
          </DialogTitle>
          <DialogDescription>
            {sent === "duplicate"
              ? `Your earlier report about this ${what} is with the VOICE team.`
              : `The VOICE team will look at this ${what}. If someone may be at risk, we take it down while we check.`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </>
    )
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const text = justification.trim()
    const problems = {
      reason: reason ? undefined : "Choose what's wrong",
      justification: text.length >= REPORT_MIN_LENGTH ? undefined : "Tell us what's wrong in a sentence or two",
      form: !staff && !token ? "Complete the check that you're a person." : undefined,
    }
    setErrors(problems)
    if (problems.reason || problems.justification || problems.form) return
    startTransition(async () => {
      const res = await sendReport({
        target,
        mediaId: mediaId === WHOLE ? null : mediaId,
        reason: reason!,
        justification: text,
        captchaToken: token ?? undefined,
      })
      if (res.ok) {
        setSent(res.data.status)
        return
      }
      setErrors({ form: res.error, justification: res.fieldErrors?.justification?.[0] })
      // A captcha token works once.
      setCaptchaReset((n) => n + 1)
    })
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>Report this {what}</DialogTitle>
        <DialogDescription>
          Tell the VOICE team what&apos;s wrong. We don&apos;t ask for your name, and the people who shared it
          won&apos;t see who reported it.
        </DialogDescription>
      </DialogHeader>

      <FieldSet data-invalid={!!errors.reason}>
        <FieldLegend variant="label">What&apos;s wrong?</FieldLegend>
        <div role="radiogroup" className="flex flex-col gap-1">
          {reportReasons.map((r) => (
            <label
              key={r}
              className={cn(
                "flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2 text-sm has-focus-visible:ring-2 has-focus-visible:ring-ring",
                reason === r ? "border-primary bg-primary/5" : "hover:bg-muted",
              )}
            >
              <input
                type="radio"
                name={`${id}-reason`}
                value={r}
                checked={reason === r}
                onChange={() => setReason(r)}
                className="mt-0.5 accent-primary"
              />
              {REPORT_REASONS[r].label}
            </label>
          ))}
        </div>
        <FieldError>{errors.reason}</FieldError>
      </FieldSet>

      {files.length > 1 && (
        <Field>
          <FieldLabel htmlFor={`${id}-file`}>Which file?</FieldLabel>
          <Select value={mediaId} onValueChange={setMediaId}>
            <SelectTrigger id={`${id}-file`} className="w-full sm:w-60">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={WHOLE}>The whole point</SelectItem>
              {files.map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}

      <Field data-invalid={!!errors.justification}>
        <FieldLabel htmlFor={`${id}-why`}>Tell us more</FieldLabel>
        <Textarea
          id={`${id}-why`}
          value={justification}
          onChange={(e) => setJustification(e.target.value)}
          maxLength={REPORT_MAX_LENGTH}
          rows={4}
          aria-invalid={!!errors.justification}
        />
        <FieldDescription>
          What you see and why it&apos;s a problem. If it&apos;s about you, say so; you don&apos;t need to give your
          name.
        </FieldDescription>
        <FieldError>{errors.justification}</FieldError>
      </Field>

      {!staff && <Turnstile siteKey={turnstileSiteKey()} onToken={setToken} resetKey={captchaReset} />}
      {errors.form && (
        <p role="alert" className="text-sm text-destructive">
          {errors.form}
        </p>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send report"}
        </Button>
      </DialogFooter>
    </form>
  )
}
