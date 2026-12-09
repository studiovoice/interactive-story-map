import { describe, expect, it } from "vitest"
import type { StoryStatus } from "@/lib/domain/schema"
import {
  canDeleteStory,
  canEditStory,
  canPublishStory,
  canReviewStory,
  canSubmitStory,
  canWithdrawStory,
} from "../workflow"

const curator = { id: "usr_cora", role: "curator" as const }
const admin = { id: "usr_ada", role: "admin" as const }
const story = (status: StoryStatus, createdBy: string | null = "usr_cora") => ({ status, createdBy })

/** Who may do what in each status; matches the table in docs/plans/submissions-curation-moderation.md. */
describe("story workflow rules", () => {
  it("edit: drafts for staff, nothing in review, published only for admins", () => {
    expect([canEditStory(curator, story("draft")), canEditStory(admin, story("draft"))]).toEqual([true, true])
    expect([canEditStory(curator, story("in_review")), canEditStory(admin, story("in_review"))]).toEqual([false, false])
    expect([canEditStory(curator, story("published")), canEditStory(admin, story("published"))]).toEqual([false, true])
    expect(canEditStory(null, story("draft"))).toBe(false)
  })

  it("submit drafts, review submissions (admins), withdraw what isn't a draft", () => {
    expect(canSubmitStory(curator, story("draft"))).toBe(true)
    expect(canSubmitStory(curator, story("in_review"))).toBe(false)
    // Admins publish their drafts directly, or submit them for another admin's opinion.
    expect(canSubmitStory(admin, story("draft"))).toBe(true)
    expect(canPublishStory(admin, story("draft"))).toBe(true)
    expect(canPublishStory(admin, story("in_review"))).toBe(false)
    expect(canPublishStory(curator, story("draft"))).toBe(false)
    expect(canReviewStory(curator, story("in_review"))).toBe(false)
    expect(canReviewStory(admin, story("in_review"))).toBe(true)
    expect(canReviewStory(admin, story("draft"))).toBe(false)
    expect(canWithdrawStory(curator, story("published"))).toBe(true)
    expect(canWithdrawStory(curator, story("in_review"))).toBe(true)
    expect(canWithdrawStory(curator, story("draft"))).toBe(false)
    expect(canWithdrawStory(null, story("published"))).toBe(false)
  })

  it("delete: admins anything, curators their own drafts", () => {
    expect(canDeleteStory(curator, story("draft"))).toBe(true)
    expect(canDeleteStory(curator, story("draft", "usr_other"))).toBe(false)
    expect(canDeleteStory(curator, story("draft", null))).toBe(false)
    expect(canDeleteStory(curator, story("published"))).toBe(false)
    expect(canDeleteStory(admin, story("published", "usr_other"))).toBe(true)
    expect(canDeleteStory(null, story("draft"))).toBe(false)
  })
})
