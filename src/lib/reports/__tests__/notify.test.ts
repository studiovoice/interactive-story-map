import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("@/lib/data/drizzle/client", () => ({ getDb: () => ({}) }))

const { takenDownEmail } = await import("../notify")

describe("takenDownEmail", () => {
  it("names the item and the reason, links to the queue, and escapes the title", () => {
    const email = takenDownEmail("ada@example.org", {
      target: { type: "story", id: "sty_1" },
      title: "Bridge <march>",
      reason: "personal-info",
      queueUrl: "https://map.example.org/admin/review/reports",
    })
    expect(email.to).toBe("ada@example.org")
    expect(email.subject).toBe("A story was taken down after a report: Bridge <march>")
    expect(email.text).toContain("Shares personal information")
    expect(email.text).toContain("https://map.example.org/admin/review/reports")
    expect(email.html).toContain("Bridge &#60;march&#62;")
    expect(email.html).not.toContain("<march>")
  })
})
