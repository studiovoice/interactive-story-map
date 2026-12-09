"use client"

import { CircleAlertIcon, GlobeIcon, SendIcon, Undo2Icon } from "lucide-react"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Button } from "@/components/ui/button"
import { publishStory, submitStory, withdrawStory } from "@/lib/actions"
import type { Role } from "@/lib/auth/permissions"
import type { StoryDetail } from "@/lib/domain/schema"
import { canEditStory, canPublishStory, canSubmitStory, canWithdrawStory } from "@/lib/stories/workflow"
import { cn } from "@/lib/utils"
import { StatusBadge } from "./story-status-badge"

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })
const when = (iso: string | null | undefined) => (iso ? dateFormat.format(new Date(iso)) : null)

/**
 * Where the story is in review, at the top of the editor, with the move the viewer can make next:
 * submit a draft (admins may also publish theirs directly), or withdraw a story in review or
 * published to edit it. A draft sent back shows the reviewer's note. `saveFirst` saves unsaved changes before
 * submitting or publishing.
 */
export function StoryReviewBar({
  story,
  viewer,
  dirty,
  saveFirst,
}: {
  story: StoryDetail
  viewer: { id: string; role: Role }
  dirty: boolean
  saveFirst: (then: () => void) => void
}) {
  const [pending, start] = useTransition()
  const [withdrawing, setWithdrawing] = useState(false)
  const [publishing, setPublishing] = useState(false)

  function submit() {
    start(async () => {
      const res = await submitStory(story.id)
      if (res.ok) toast.success("Sent for review")
      else toast.error(res.error)
    })
  }

  const sentBack = story.status === "draft" && story.reviewNote
  const tone =
    story.status === "published"
      ? "border-emerald-500/30 bg-emerald-500/5"
      : story.status === "in_review" || sentBack
        ? "border-amber-500/40 bg-amber-500/5"
        : "bg-muted/40"

  return (
    <section className={cn("flex flex-col gap-2 rounded-md border p-3 text-sm", tone)} aria-label="Review status">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={story.status} />
        <span className="min-w-0 flex-1 text-muted-foreground">
          {story.status === "draft" &&
            (sentBack ? `Changes requested ${when(story.reviewedAt) ?? ""}` : "Only staff can see it.")}
          {story.status === "in_review" && `Submitted ${when(story.submittedAt) ?? ""}. Locked until it's reviewed.`}
          {story.status === "published" &&
            (canEditStory(viewer, story)
              ? "Live. Saving updates the public story."
              : "Live. Withdraw it to make changes; it's offline until approved again.")}
        </span>
        {canPublishStory(viewer, story) && (
          <Button
            size="sm"
            disabled={pending}
            onClick={() => (dirty ? saveFirst(() => setPublishing(true)) : setPublishing(true))}
          >
            <GlobeIcon /> {dirty ? "Save & publish" : "Publish"}
          </Button>
        )}
        {canSubmitStory(viewer, story) && (
          // Secondary for admins, who'd usually publish their own story directly.
          <Button
            size="sm"
            variant={canPublishStory(viewer, story) ? "outline" : "default"}
            disabled={pending}
            onClick={() => (dirty ? saveFirst(submit) : submit())}
          >
            <SendIcon /> {pending ? "Sending…" : dirty ? "Save & submit" : "Submit for review"}
          </Button>
        )}
        {canWithdrawStory(viewer, story) && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => setWithdrawing(true)}>
            <Undo2Icon /> Withdraw to edit
          </Button>
        )}
      </div>
      {sentBack && (
        <p className="flex gap-2 whitespace-pre-line">
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
          <span>{story.reviewNote}</span>
        </p>
      )}
      <ConfirmDelete
        open={withdrawing}
        onOpenChange={setWithdrawing}
        title="Withdraw this story?"
        description={
          story.status === "published"
            ? "It goes back to draft and comes off the public site until it's submitted and approved again."
            : "It goes back to draft so you can edit it. Submit it again when it's ready."
        }
        confirmLabel="Withdraw"
        pendingLabel="Withdrawing…"
        successMessage="Withdrawn to draft"
        action={() => withdrawStory(story.id)}
      />
      <ConfirmDelete
        open={publishing}
        onOpenChange={setPublishing}
        title="Publish this story?"
        description="It goes live straight away, without review, and its points show on the public map."
        confirmLabel="Publish"
        pendingLabel="Publishing…"
        destructive={false}
        successMessage="Published"
        action={() => publishStory(story.id)}
      />
    </section>
  )
}
