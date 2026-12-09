"use client"

import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  InboxIcon,
  RotateCcwIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import Link from "next/link"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { ConfirmDelete } from "@/components/confirm-delete"
import { PointMedia } from "@/components/points/point-media"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import {
  deleteSubmissions,
  restoreSubmission,
  screenSubmissions,
  type ActionResult,
  type ScreenResult,
} from "@/lib/actions"
import type { PointListRow } from "@/lib/domain/schema"
import { mediaSummary } from "@/lib/points/media"
import { formatCaptured, formatInstant } from "@/lib/time"
import { cn } from "@/lib/utils"
import { placeLine } from "@/lib/points/place-label"

export type SubmissionTab = "waiting" | "rejected"

/** Common reasons, to fill the reason in one click (it can still be edited). */
const QUICK_REASONS = [
  "Not about a place or event",
  "Spam or advertising",
  "Shows people who could be identified",
  "Offensive or abusive",
  "Duplicate of another submission",
  "Files are unusable",
]

/**
 * The screening queue (or the rejected list): one card per submission, each with its own actions,
 * plus a bar to act on the selected ones at once. Actions refresh the page; anything another
 * screener already handled is skipped and reported.
 */
export function SubmissionQueue({
  tab,
  rows,
  total,
  page,
  pageSize,
  names,
  notice,
}: {
  tab: SubmissionTab
  rows: PointListRow[]
  total: number
  page: number
  pageSize: number
  /** Staff names by id, for "rejected by". */
  names: Record<string, string>
  /** Shown under the list switcher, above the list (submissions whose files aren't ready). */
  notice?: React.ReactNode
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [rejecting, setRejecting] = useState<string[] | null>(null)
  const [deleting, setDeleting] = useState<string[] | null>(null)
  const [pending, start] = useTransition()

  const ids = rows.map((r) => r.id)
  const chosen = ids.filter((id) => selected.has(id))
  const allChosen = rows.length > 0 && chosen.length === rows.length
  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  const clear = (done: string[]) => setSelected((prev) => new Set([...prev].filter((id) => !done.includes(id))))

  function accept(list: string[]) {
    start(async () => {
      const res = await screenSubmissions(list, { accept: true })
      if (report(res, "Accepted into the pool")) clear(list)
    })
  }

  function restore(id: string) {
    start(async () => {
      const res = await restoreSubmission(id)
      if (!res.ok) return void toast.error(res.error)
      toast.success("Back in the queue")
      clear([id])
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Submission lists" className="flex gap-2">
        <Button asChild size="sm" variant={tab === "waiting" ? "secondary" : "ghost"}>
          <Link href="/admin/review/submissions">Waiting</Link>
        </Button>
        <Button asChild size="sm" variant={tab === "rejected" ? "secondary" : "ghost"}>
          <Link href="/admin/review/submissions?tab=rejected">Rejected</Link>
        </Button>
      </nav>

      {notice}

      {rows.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon />
            </EmptyMedia>
            <EmptyTitle>{tab === "waiting" ? "Nothing to screen" : "No rejected submissions"}</EmptyTitle>
            <EmptyDescription>
              {tab === "waiting"
                ? "Public submissions show up here once their files are processed."
                : "Rejected submissions stay here for 30 days, in case one should be restored."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <div className="sticky top-14 z-10 flex flex-wrap items-center gap-2 rounded-lg border bg-background/95 px-3 py-2 backdrop-blur">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={allChosen ? true : chosen.length ? "indeterminate" : false}
                onCheckedChange={(on) => setSelected(new Set(on === true ? ids : []))}
                aria-label="Select all on this page"
              />
              {chosen.length ? `${chosen.length} selected` : `${total} ${tab === "waiting" ? "waiting" : "rejected"}`}
            </label>
            {chosen.length > 0 && (
              <div className="ml-auto flex flex-wrap gap-2">
                {tab === "waiting" && (
                  <>
                    <Button size="sm" disabled={pending} onClick={() => accept(chosen)}>
                      <CheckIcon /> Accept {chosen.length}
                    </Button>
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => setRejecting(chosen)}>
                      <XIcon /> Reject {chosen.length}
                    </Button>
                  </>
                )}
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => setDeleting(chosen)}>
                  <Trash2Icon /> Delete {chosen.length}
                </Button>
              </div>
            )}
          </div>

          <ol className="flex flex-col gap-3">
            {rows.map((p) => (
              <li
                key={p.id}
                className={cn(
                  "flex flex-col gap-3 rounded-lg border p-3 sm:flex-row",
                  selected.has(p.id) && "border-primary bg-primary/5",
                )}
              >
                <div className="flex gap-3">
                  <Checkbox
                    className="mt-1"
                    checked={selected.has(p.id)}
                    onCheckedChange={(on) => toggle(p.id, on === true)}
                    aria-label={`Select “${p.title}”`}
                  />
                  <PointMedia point={p} badge={false} className="aspect-4/3 w-32 shrink-0 rounded-md sm:w-40" />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <h2 className="font-medium">{p.title}</h2>
                  {p.description && <p className="line-clamp-3 text-sm text-muted-foreground">{p.description}</p>}
                  <p className="text-xs text-muted-foreground">
                    {[
                      placeLine(p) || "No place name",
                      formatCaptured(p.capturedAt, p.timePrecision === "approximate"),
                      p.media.length ? mediaSummary(p.media) : "No files",
                      `Submitted ${formatInstant(p.createdAt)}`,
                    ].join(" · ")}
                  </p>
                  {tab === "rejected" && (
                    <p className="text-sm">
                      <span className="text-muted-foreground">
                        Rejected {p.screenedAt ? formatInstant(p.screenedAt) : ""}
                        {p.screenedBy && names[p.screenedBy] ? ` by ${names[p.screenedBy]}` : ""}:
                      </span>{" "}
                      {p.rejectedReason}
                    </p>
                  )}
                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
                    {tab === "waiting" ? (
                      <>
                        <Button size="sm" disabled={pending} onClick={() => accept([p.id])}>
                          <CheckIcon /> Accept
                        </Button>
                        <Button size="sm" variant="outline" disabled={pending} onClick={() => setRejecting([p.id])}>
                          <XIcon /> Reject
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" variant="outline" disabled={pending} onClick={() => restore(p.id)}>
                        <RotateCcwIcon /> Restore
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" disabled={pending} onClick={() => setDeleting([p.id])}>
                      <Trash2Icon /> {tab === "waiting" ? "Delete as spam" : "Delete now"}
                    </Button>
                    <Button asChild size="sm" variant="link" className="ml-auto">
                      <Link href={`/?point=${p.id}`} target="_blank">
                        Open with all files <ExternalLinkIcon />
                      </Link>
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ol>

          <Pager tab={tab} page={page} pageCount={Math.ceil(total / pageSize)} />
        </>
      )}

      <RejectDialog ids={rejecting} onClose={() => setRejecting(null)} onDone={(done) => clear(done)} />
      <ConfirmDelete
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={deleting && deleting.length > 1 ? `Delete ${deleting.length} submissions?` : "Delete this submission?"}
        description={
          tab === "waiting"
            ? "For spam: deleted now with its files, without the 30 days a rejection waits. This can't be undone."
            : "Deleted now with its files, instead of after 30 days. This can't be undone."
        }
        successMessage="Deleted"
        action={async () => {
          const list = deleting ?? []
          const res = await deleteSubmissions(list)
          if (res.ok) {
            clear(list)
            if (res.data.skipped) toast.info(skippedText(res.data.skipped, "were already accepted or gone"))
          }
          return res
        }}
      />
    </div>
  )
}

function RejectDialog({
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
              report(res, "Rejected")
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

function Pager({ tab, page, pageCount }: { tab: SubmissionTab; page: number; pageCount: number }) {
  if (pageCount <= 1) return null
  const href = (n: number) => {
    const params = new URLSearchParams()
    if (tab === "rejected") params.set("tab", "rejected")
    if (n > 1) params.set("page", String(n))
    const qs = params.toString()
    return `/admin/review/submissions${qs ? `?${qs}` : ""}`
  }
  return (
    <nav aria-label="Pages" className="flex items-center justify-center gap-2 text-sm">
      <Button asChild={page > 1} size="sm" variant="ghost" disabled={page <= 1}>
        {page > 1 ? (
          <Link href={href(page - 1)}>
            <ChevronLeftIcon /> Previous
          </Link>
        ) : (
          <span>
            <ChevronLeftIcon /> Previous
          </span>
        )}
      </Button>
      <span className="text-muted-foreground tabular-nums">
        Page {page} of {pageCount}
      </span>
      <Button asChild={page < pageCount} size="sm" variant="ghost" disabled={page >= pageCount}>
        {page < pageCount ? (
          <Link href={href(page + 1)}>
            Next <ChevronRightIcon />
          </Link>
        ) : (
          <span>
            Next <ChevronRightIcon />
          </span>
        )}
      </Button>
    </nav>
  )
}

/** Toasts the outcome of a bulk action; true if it went through. */
function report(res: ActionResult<ScreenResult>, verb: string): boolean {
  if (!res.ok) {
    toast.error(res.error)
    return false
  }
  const { done, skipped } = res.data
  if (done) toast.success(done === 1 ? verb : `${verb}: ${done}`)
  if (skipped) toast.info(skippedText(skipped, "were already screened by someone else"))
  return true
}

const skippedText = (n: number, what: string) => `${n} ${n === 1 ? what.replace("were", "was") : what}`
