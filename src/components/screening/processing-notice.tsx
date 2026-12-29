"use client"

import { LoaderIcon, RotateCcwIcon, ShieldOffIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Button } from "@/components/ui/button"
import { deleteSubmissions, retrySubmissionProcessing } from "@/lib/actions"
import type { PointListRow } from "@/lib/domain/schema"
import { formatInstant } from "@/lib/time"

/** A submission waiting longer than this means the worker probably isn't running. */
const STALLED_MS = 60 * 60 * 1000

/** "over 2 hours", "over 3 days". */
function waited(ms: number): string {
  const hours = Math.floor(ms / (60 * 60 * 1000))
  if (hours < 24) return `over ${hours} hour${hours === 1 ? "" : "s"}`
  const days = Math.floor(hours / 24)
  return `over ${days} day${days === 1 ? "" : "s"}`
}

/**
 * Above the screening queue: whether file processing is on, and the submissions that aren't in the
 * queue yet because of their files. Ones still processing join the queue by themselves; ones whose
 * files failed can be tried again (once the worker is fixed). Either can be deleted (spam).
 */
export function ProcessingNotice({
  enabled,
  processing,
  processingRows,
  failed,
  failedRows,
}: {
  enabled: boolean
  processing: number
  processingRows: PointListRow[]
  failed: number
  failedRows: PointListRow[]
}) {
  const [pending, start] = useTransition()
  const [deleting, setDeleting] = useState<string | null>(null)
  // When the list was shown, for "waited since" (the page refreshes after every action).
  const [renderedAt] = useState(() => Date.now())
  const oldest = processingRows[0]
  const stalled = oldest && renderedAt - Date.parse(oldest.createdAt) > STALLED_MS

  function retry(id: string) {
    start(async () => {
      const res = await retrySubmissionProcessing(id)
      if (!res.ok) return void toast.error(res.error)
      toast.success("Processing its file again")
    })
  }

  const row = (p: PointListRow, actions: React.ReactNode) => (
    <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
      <span className="min-w-0 flex-1 truncate font-medium">{p.title}</span>
      <span className="text-muted-foreground">Sent {formatInstant(p.createdAt)}</span>
      <div className="flex gap-1">
        {actions}
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setDeleting(p.id)}>
          <Trash2Icon /> Delete
        </Button>
      </div>
    </li>
  )

  if (enabled && !processing && !failed) return null

  return (
    <div className="flex flex-col gap-3">
      {!enabled && (
        <section className="flex gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm" role="note">
          <ShieldOffIcon className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
          <p>
            <span className="font-medium">File processing is off</span> (<code>MEDIA_PROCESSING=off</code>). Hidden data
            such as GPS isn&apos;t removed from uploaded files (except photos sent by the public, which are cleaned in
            the visitor&apos;s browser), faces aren&apos;t blurred, and the public is served them as uploaded. Check
            each file before accepting it, and turn processing on, with the worker running, before opening the form to
            everyone.
          </p>
        </section>
      )}

      {processing > 0 && (
        <section className="flex flex-col gap-2 rounded-lg border p-3">
          <h2 className="flex items-center gap-2 text-sm font-medium">
            <LoaderIcon className="size-4 text-muted-foreground" aria-hidden />
            {processing === 1
              ? "1 submission is having hidden data removed from its file"
              : `${processing} submissions are having hidden data removed from their files`}
          </h2>
          <p className="text-sm text-muted-foreground">
            {stalled
              ? `The oldest has waited ${waited(renderedAt - Date.parse(oldest.createdAt))}. Check that the processing worker is running.`
              : "They join the queue when that's done. Delete any that are obviously spam."}
          </p>
          <ul className="flex flex-col divide-y">{processingRows.map((p) => row(p, null))}</ul>
        </section>
      )}

      {failed > 0 && (
        <section className="flex flex-col gap-2 rounded-lg border border-destructive/40 p-3">
          <h2 className="flex items-center gap-2 text-sm font-medium">
            <TriangleAlertIcon className="size-4 text-destructive" aria-hidden />
            {failed === 1 ? "1 submission's file" : `${failed} submissions' files`} couldn&apos;t be processed
          </h2>
          <p className="text-sm text-muted-foreground">
            They can&apos;t be screened until their hidden data is removed. Try again, or delete them if the files are
            broken.
          </p>
          <ul className="flex flex-col divide-y">
            {failedRows.map((p) =>
              row(
                p,
                <Button size="sm" variant="outline" disabled={pending} onClick={() => retry(p.id)}>
                  <RotateCcwIcon /> Try again
                </Button>,
              ),
            )}
          </ul>
        </section>
      )}

      <ConfirmDelete
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this submission?"
        description="Deleted now with its file. This can't be undone."
        successMessage="Deleted"
        action={() => deleteSubmissions(deleting ? [deleting] : [])}
      />
    </div>
  )
}
