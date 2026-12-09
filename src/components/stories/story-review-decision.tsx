"use client"

import { CheckIcon, HistoryIcon, Undo2Icon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { reviewStory } from "@/lib/actions"
import type { AuditAction, AuditEntry } from "@/lib/domain/schema"

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })

const actionLabels: Partial<Record<AuditAction, string>> = {
  "story.submit": "Submitted for review",
  "story.approve": "Approved and published",
  "story.request_changes": "Sent back for changes",
  "story.withdraw": "Withdrawn to draft",
  "story.delete": "Deleted",
  "story.publish": "Published without review",
  "story.hold": "Taken down for moderation",
  "story.release": "Back up after moderation",
  "story.remove": "Taken offline by a moderator",
}

/**
 * For admins, above a story waiting for review: who submitted it, its history, and the decision.
 * Publishing or sending it back returns to the review queue.
 */
export function StoryReviewDecision({ storyId, history }: { storyId: string; history: AuditEntry[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [sendingBack, setSendingBack] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [note, setNote] = useState("")
  const [noteError, setNoteError] = useState<string | null>(null)
  const submitted = history.find((e) => e.action === "story.submit")

  function decide(approve: boolean) {
    start(async () => {
      const res = await reviewStory(storyId, { approve, note })
      if (!res.ok) {
        if (res.fieldErrors?.note) setNoteError(res.fieldErrors.note[0])
        else toast.error(res.error)
        return
      }
      toast.success(approve ? "Published" : "Sent back to the curator")
      setSendingBack(false)
      router.push("/admin/review/stories")
    })
  }

  return (
    <section
      aria-label="Review this story"
      className="mx-3 mt-3 flex flex-wrap items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-sm sm:mx-4"
    >
      <span className="min-w-0 flex-1">
        <span className="font-medium">Waiting for your review.</span>{" "}
        <span className="text-muted-foreground">
          {submitted && (
            <>
              Submitted {dateFormat.format(new Date(submitted.at))}
              {submitted.actorName && <> by {submitted.actorName}</>}.
            </>
          )}
        </span>
      </span>
      <Button size="sm" variant="ghost" onClick={() => setShowHistory(true)}>
        <HistoryIcon /> History
      </Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => setSendingBack(true)}>
        <Undo2Icon /> Send back
      </Button>
      <Button size="sm" disabled={pending} onClick={() => decide(true)}>
        <CheckIcon /> {pending && !sendingBack ? "Publishing…" : "Approve & publish"}
      </Button>

      <Dialog open={sendingBack} onOpenChange={setSendingBack}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send back for changes</DialogTitle>
            <DialogDescription>
              The story goes back to draft. The curator sees your note at the top of the editor.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="review-note">What needs to change</Label>
            <Textarea
              id="review-note"
              rows={4}
              value={note}
              aria-invalid={!!noteError}
              onChange={(e) => {
                setNote(e.target.value)
                setNoteError(null)
              }}
            />
            {noteError && <p className="text-sm text-destructive">{noteError}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => setSendingBack(false)}>
              Cancel
            </Button>
            <Button disabled={pending} onClick={() => decide(false)}>
              {pending ? "Sending…" : "Send back"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showHistory} onOpenChange={setShowHistory}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>History</DialogTitle>
            <DialogDescription>Submissions and reviews of this story, newest first.</DialogDescription>
          </DialogHeader>
          <StoryHistory history={history} />
        </DialogContent>
      </Dialog>
    </section>
  )
}

export function StoryHistory({ history }: { history: AuditEntry[] }) {
  if (!history.length) return <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
  return (
    <ol className="flex max-h-[60dvh] flex-col gap-3 overflow-y-auto text-sm">
      {history.map((e) => (
        <li key={e.id} className="flex flex-col gap-0.5">
          <span>
            <span className="font-medium">{actionLabels[e.action] ?? e.action}</span>
            {e.actorName && <span className="text-muted-foreground"> by {e.actorName}</span>}
          </span>
          <span className="text-xs text-muted-foreground">{dateFormat.format(new Date(e.at))}</span>
          {e.note && <span className="whitespace-pre-line">{e.note}</span>}
        </li>
      ))}
    </ol>
  )
}
