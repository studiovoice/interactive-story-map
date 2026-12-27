import { describe, expect, it } from "vitest"
import type { Point, StoryStatus } from "@/lib/domain/schema"
import { hiddenReason } from "../visibility"

const why = (point: Partial<Point>, ...stories: StoryStatus[]) =>
  hiddenReason(
    { status: "accepted", processingStatus: "ready", heldAt: null, ...point },
    stories.map((storyStatus) => ({ storyStatus })),
  )

describe("hiddenReason", () => {
  it("says where an accepted point's stories are", () => {
    expect(why({})).toBe("It isn't in a story yet.")
    expect(why({}, "draft")).toBe("Its story is still a draft.")
    expect(why({}, "in_review")).toBe("Its story is waiting for review.")
    expect(why({}, "draft", "in_review")).toBe("None of its stories are published yet.")
    // The store says it's hidden though a story is published: that story is held.
    expect(why({}, "draft", "published")).toBe("Its story was taken down for moderation.")
  })

  it("says when the point itself isn't accepted, whatever its stories", () => {
    expect(why({ status: "submitted" })).toMatch(/waiting for review/)
    expect(why({ status: "submitted", processingStatus: "processing" })).toMatch(/still being processed/)
    expect(why({ status: "submitted", processingStatus: "failed" })).toMatch(/couldn't be processed/)
    expect(why({ status: "rejected" }, "published")).toBe("It was rejected.")
    expect(why({ heldAt: "2026-03-15T10:00:00.000Z" }, "published")).toBe("It was taken down for moderation.")
  })
})
