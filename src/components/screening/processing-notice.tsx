"use client"

import { LoaderIcon, RotateCcwIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Button } from "@/components/ui/button"
import { deleteSubmissions, retrySubmissionProcessing } from "@/lib/actions"
import type { PointListRow } from "@/lib/domain/schema"
import { formatInstant } from "@/lib/time"

/**
 * Above the screening queue: submissions that aren't in it yet because of their files. Ones still
 * processing only get a count (they join the queue by themselves); ones whose files failed are listed
 * to try again (once the worker is fixed) or delete.
 */
export function ProcessingNotice({
  processing,
  failedRows,
  failed,
}: {
  processing: number
  failed: number
  failedRows: PointListRow[]
}) {
  const [pending, start] = useTransition()
  const [deleting, setDeleting] = useState<string | null>(null)
  if (!processing && !failed) return null

  function retry(id: string) {
    start(async () => {
      const res = await retrySubmissionProcessing(id)
      if (!res.ok) return void toast.error(res.error)
      toast.success("Processing its files again")
    })
  }

  return (
    <div className="flex flex-col gap-3">
      {processing > 0 && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <LoaderIcon className="size-4" aria-hidden />
          {processing === 1 ? "1 more submission is" : `${processing} more submissions are`} having hidden data removed
          from their files. {processing === 1 ? "It joins" : "They join"} the queue when that&apos;s done.
        </p>
      )}
      {failed > 0 && (
        <section className="flex flex-col gap-2 rounded-lg border border-destructive/40 p-3">
          <h2 className="flex items-center gap-2 text-sm font-medium">
            <TriangleAlertIcon className="size-4 text-destructive" aria-hidden />
            {failed === 1 ? "1 submission's files" : `${failed} submissions' files`} couldn&apos;t be processed
          </h2>
          <p className="text-sm text-muted-foreground">
            They can&apos;t be screened until their hidden data is removed. Try again, or delete them if the files are
            broken.
          </p>
          <ul className="flex flex-col divide-y">
            {failedRows.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{p.title}</span>
                <span className="text-muted-foreground">Sent {formatInstant(p.createdAt)}</span>
                <div className="flex gap-1">
                  <Button size="sm" variant="outline" disabled={pending} onClick={() => retry(p.id)}>
                    <RotateCcwIcon /> Try again
                  </Button>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => setDeleting(p.id)}>
                    <Trash2Icon /> Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ConfirmDelete
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this submission?"
        description="Deleted now with its files. This can't be undone."
        successMessage="Deleted"
        action={() => deleteSubmissions(deleting ? [deleting] : [])}
      />
    </div>
  )
}
