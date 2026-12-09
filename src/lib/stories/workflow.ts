/**
 * Who may do what to a story in each status (docs/plans/submissions-curation-moderation.md). Pure,
 * so the server actions (the real check) and the editor (which buttons to show) agree.
 *
 *   draft      edit, submit, publish directly (admins), delete (admins; curators their own)
 *   in_review  locked: withdraw it to edit; admins approve or send it back
 *   published  withdraw it to edit (it goes offline); admins may also fix it in place
 */
import { can, type Role } from "@/lib/auth/permissions"
import type { StoryStatus } from "@/lib/domain/schema"

type Who = { id: string; role: Role } | null
type StoryState = { status: StoryStatus; createdBy?: string | null }

export function canEditStory(who: Who, story: StoryState): boolean {
  if (!who || !can(who.role, { story: ["edit"] })) return false
  if (story.status === "in_review") return false
  if (story.status === "published") return can(who.role, { story: ["review"] })
  return true
}

/** Curators submit their drafts; admins may too, for another admin's opinion. */
export const canSubmitStory = (who: Who, story: StoryState) =>
  story.status === "draft" && !!who && can(who.role, { story: ["submit"] })

/** Admins publish their own drafts without review. */
export const canPublishStory = (who: Who, story: StoryState) =>
  story.status === "draft" && !!who && can(who.role, { story: ["review"] })

export const canReviewStory = (who: Who, story: StoryState) =>
  story.status === "in_review" && !!who && can(who.role, { story: ["review"] })

export const canWithdrawStory = (who: Who, story: StoryState) =>
  story.status !== "draft" && !!who && can(who.role, { story: ["submit"] })

/** Admins delete any story; curators only drafts they started. */
export function canDeleteStory(who: Who, story: StoryState): boolean {
  if (!who) return false
  if (can(who.role, { story: ["delete"] })) return true
  return story.status === "draft" && story.createdBy === who.id && can(who.role, { story: ["delete-own-draft"] })
}

/** Why `canEditStory` said no, for the editor's banner and the action's error. */
export function editLockReason(story: StoryState): string | null {
  if (story.status === "in_review") return "This story is waiting for review. Withdraw it to make changes."
  if (story.status === "published") return "This story is published. Withdraw it to make changes."
  return null
}
