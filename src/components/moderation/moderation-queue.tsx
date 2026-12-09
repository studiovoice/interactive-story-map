"use client"

import {
  CheckIcon,
  EyeOffIcon,
  ExternalLinkIcon,
  PencilIcon,
  ShieldAlertIcon,
  Trash2Icon,
  WrenchIcon,
} from "lucide-react"
import Link from "next/link"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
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
import { decideModeration, holdContent, type ModerationInput } from "@/lib/actions"
import { REPORT_REASONS, type ReportTarget } from "@/lib/domain/schema"
import type { ModerationEntry } from "@/lib/queries"
import { cn } from "@/lib/utils"

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })

const STATUS: Record<string, string> = {
  submitted: "Submission",
  accepted: "In the pool",
  rejected: "Rejected",
  draft: "Draft story",
  in_review: "Story in review",
  published: "Published story",
}

/** Reported and held items, each with its open reports and the decisions. */
export function ModerationQueue({ items }: { items: ModerationEntry[] }) {
  return (
    <ol className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={`${item.target.type}:${item.target.id}`}>
          <ModerationCard item={item} />
        </li>
      ))}
    </ol>
  )
}

type Decision = ModerationInput["action"] | "hold"

function ModerationCard({ item }: { item: ModerationEntry }) {
  const [deciding, setDeciding] = useState<Decision | null>(null)
  const { target } = item
  const isPoint = target.type === "point"
  const viewHref = isPoint ? `/?point=${target.id}` : `/stories/${target.id}`
  const editHref = isPoint ? `/points/${target.id}/edit` : `/stories/${target.id}/edit`
  const spamOnly = item.reports.length > 0 && item.reports.every((r) => r.spam)
  return (
    <Card className={cn(item.severe && "border-destructive/50")}>
      <CardHeader>
        <div className="mb-1 flex flex-wrap items-center gap-1.5">
          {item.severe && (
            <Badge variant="destructive">
              <ShieldAlertIcon /> Severe
            </Badge>
          )}
          {item.heldAt ? (
            <Badge variant="secondary">
              <EyeOffIcon /> Taken down {when.format(new Date(item.heldAt))}
            </Badge>
          ) : (
            <Badge variant="outline">Still up</Badge>
          )}
          {spamOnly && <Badge variant="outline">Looks like spam</Badge>}
        </div>
        <CardTitle>{item.title}</CardTitle>
        <CardDescription>
          {isPoint ? "Point" : "Story"} · {STATUS[item.status] ?? item.status} · {item.reports.length} open{" "}
          {item.reports.length === 1 ? "report" : "reports"}
          {item.heldReason && <span className="mt-1 block">{item.heldReason}</span>}
        </CardDescription>
        <CardAction className="flex gap-1">
          <Button asChild variant="ghost" size="sm">
            <Link href={viewHref} target="_blank">
              <ExternalLinkIcon /> View
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href={editHref} target="_blank">
              <PencilIcon /> Edit
            </Link>
          </Button>
        </CardAction>
      </CardHeader>
      {item.reports.length > 0 && (
        <CardContent>
          <ol className="flex flex-col gap-2.5">
            {item.reports.map((r) => (
              <li key={r.id} className="rounded-md border bg-muted/30 px-3 py-2 text-sm">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={cn("font-medium", r.severe && "text-destructive")}>
                    {REPORT_REASONS[r.reason].label}
                  </span>
                  {r.mediaId && <Badge variant="outline">{item.fileNames[r.mediaId] ?? "A file since removed"}</Badge>}
                  {r.spam && <Badge variant="outline">Looks like spam</Badge>}
                  <span className="ml-auto text-xs text-muted-foreground">{when.format(new Date(r.createdAt))}</span>
                </div>
                <p className="mt-1 whitespace-pre-line text-muted-foreground">{r.justification}</p>
              </li>
            ))}
          </ol>
        </CardContent>
      )}
      <CardFooter className="flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => setDeciding("keep")}>
          <CheckIcon /> {item.heldAt ? "Put it back up" : "Keep it up"}
        </Button>
        <Button size="sm" variant="outline" onClick={() => setDeciding("fixed")}>
          <WrenchIcon /> I fixed it
        </Button>
        <Button size="sm" variant="outline" onClick={() => setDeciding("remove")}>
          <Trash2Icon /> Remove
        </Button>
        {!item.heldAt && (
          <Button size="sm" onClick={() => setDeciding("hold")}>
            <EyeOffIcon /> Take down while deciding
          </Button>
        )}
      </CardFooter>
      <DecisionDialog target={target} decision={deciding} held={!!item.heldAt} onClose={() => setDeciding(null)} />
    </Card>
  )
}

/** "Take down" for moderators, anywhere a point or story is shown; it then joins the queue. */
export function HoldButton({ target, iconOnly = false }: { target: ReportTarget; iconOnly?: boolean }) {
  const [open, setOpen] = useState(false)
  const label = `Take this ${target.type} down`
  return (
    <>
      <Button
        variant="ghost"
        size={iconOnly ? "icon-sm" : "sm"}
        className="text-muted-foreground"
        aria-label={label}
        title={label}
        onClick={() => setOpen(true)}
      >
        <EyeOffIcon />
        {!iconOnly && "Take down"}
      </Button>
      <DecisionDialog target={target} decision={open ? "hold" : null} held={false} onClose={() => setOpen(false)} />
    </>
  )
}

const COPY: Record<
  Decision,
  {
    title: string
    description: (what: string, held: boolean) => string
    label: string
    note: string
    required: boolean
  }
> = {
  keep: {
    title: "Keep it up",
    description: (what, held) =>
      `Nothing needs to change. The reports are closed${held ? ` and the ${what} goes back up` : ""}. If people report it again for the same reasons, it takes more of them to take it down.`,
    label: "Why it stays (optional)",
    note: "",
    required: false,
  },
  fixed: {
    title: "Mark as fixed",
    description: (what, held) =>
      `Use this after editing the ${what} (hiding the exact spot, removing a file, changing the text). The reports are closed${held ? ` and it goes back up` : ""}.`,
    label: "What you changed",
    note: "",
    required: true,
  },
  remove: {
    title: "Remove it",
    description: (what) =>
      what === "point"
        ? "The point leaves the pool and every story; it's deleted after 30 days (restore it from Submissions → Rejected until then)."
        : "The story goes offline, back to draft. Its curators see your note in the editor.",
    label: "Why it's removed",
    note: "",
    required: true,
  },
  hold: {
    title: "Take it down while you decide",
    description: (what) => `The ${what} disappears from the public site until you keep it up, fix it or remove it.`,
    label: "Why",
    note: "Reported; checking",
    required: true,
  },
}

function DecisionDialog({
  target,
  decision,
  held,
  onClose,
}: {
  target: ReportTarget
  decision: Decision | null
  held: boolean
  onClose: () => void
}) {
  return (
    <Dialog open={decision !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {decision && <DecisionForm key={decision} target={target} decision={decision} held={held} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function DecisionForm({
  target,
  decision,
  held,
  onDone,
}: {
  target: ReportTarget
  decision: Decision
  held: boolean
  onDone: () => void
}) {
  const copy = COPY[decision]
  const what = target.type
  const [note, setNote] = useState(copy.note)
  const [deleteNow, setDeleteNow] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function confirm() {
    if (copy.required && !note.trim()) {
      setError("Add a few words: they go in the history.")
      return
    }
    start(async () => {
      const res =
        decision === "hold"
          ? await holdContent(target, note)
          : await decideModeration(
              target,
              decision === "remove" ? { action: "remove", note, deleteNow } : { action: decision, note },
            )
      if (!res.ok) {
        setError(res.fieldErrors?.note?.[0] ?? res.error)
        return
      }
      toast.success(
        decision === "hold"
          ? "Taken down"
          : decision === "remove"
            ? deleteNow
              ? "Deleted"
              : "Removed"
            : held
              ? "Back up"
              : "Reports closed",
      )
      onDone()
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{copy.title}</DialogTitle>
        <DialogDescription>{copy.description(what, held)}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="moderation-note">{copy.label}</Label>
        <Textarea
          id="moderation-note"
          rows={3}
          value={note}
          aria-invalid={!!error}
          onChange={(e) => {
            setNote(e.target.value)
            setError(null)
          }}
        />
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
      {decision === "remove" && what === "point" && (
        <div className="flex items-start gap-2">
          <Checkbox id="delete-now" checked={deleteNow} onCheckedChange={(v) => setDeleteNow(v === true)} />
          <Label htmlFor="delete-now" className="flex-col items-start gap-0.5 font-normal">
            <span className="font-medium">Delete it now, with its files</span>
            <span className="text-muted-foreground">
              For content that&apos;s harmful to keep (a home address, a child). This can&apos;t be undone.
            </span>
          </Label>
        </div>
      )}
      <DialogFooter>
        <Button variant="outline" disabled={pending} onClick={onDone}>
          Cancel
        </Button>
        <Button
          variant={decision === "remove" && deleteNow ? "destructive" : "default"}
          disabled={pending}
          onClick={confirm}
        >
          {pending ? "Saving…" : copy.title}
        </Button>
      </DialogFooter>
    </>
  )
}
