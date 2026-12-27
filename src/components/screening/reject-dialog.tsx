"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { screenSubmissions, type ActionResult, type ScreenResult } from "@/lib/actions"

/** Common reasons, to fill the reason in one click (it can still be edited). */
const QUICK_REASONS = [
  "Not about a place or event",
  "Spam or advertising",
  "Shows people who could be identified",
  "Offensive or abusive",
  "Duplicate of another submission",
  "Files are unusable",
]

/** Asks why, then rejects the submissions. Open while `ids` is set. */
export function RejectDialog({
  ids,
  onClose,
  onDone,
}: {
  ids: string[] | null
  onClose: () => void
  onDone: (ids: string[]) => void
}) {
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const open = ids !== null
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose()
        setReason("")
        setError(null)
      }}
    >
      <DialogContent>
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            if (!ids) return
            start(async () => {
              const res = await screenSubmissions(ids, { accept: false, reason })
              if (!res.ok) return setError(res.fieldErrors?.reason?.[0] ?? res.error)
              reportScreened(res, "Rejected")
              onDone(ids)
              onClose()
            })
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {ids && ids.length > 1 ? `Reject ${ids.length} submissions?` : "Reject this submission?"}
            </DialogTitle>
            <DialogDescription>
              Curators won&apos;t see it. It stays under Rejected for 30 days, in case it should be restored, then
              it&apos;s deleted with its files.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={!!error}>
            <FieldLabel htmlFor="reject-reason">Reason</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_REASONS.map((r) => (
                <Button
                  key={r}
                  type="button"
                  size="xs"
                  variant={reason === r ? "secondary" : "outline"}
                  onClick={() => setReason(r)}
                >
                  {r}
                </Button>
              ))}
            </div>
            <Textarea
              id="reject-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={500}
              aria-invalid={!!error}
              placeholder="Or say why in your own words"
            />
            {error && <FieldError>{error}</FieldError>}
          </Field>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={pending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? "Rejecting…" : "Reject"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Toasts the outcome of a bulk action; true if it went through. */
export function reportScreened(res: ActionResult<ScreenResult>, verb: string): boolean {
  if (!res.ok) {
    toast.error(res.error)
    return false
  }
  const { done, skipped } = res.data
  if (done) toast.success(done === 1 ? verb : `${verb}: ${done}`)
  if (skipped) toast.info(skippedText(skipped, "were already screened by someone else"))
  return true
}

export const skippedText = (n: number, what: string) => `${n} ${n === 1 ? what.replace("were", "was") : what}`
