import Link from "next/link"
import { can, type Role } from "@/lib/auth/permissions"
import { getModerationCount, getReviewCount, getSubmissionCount } from "@/lib/queries"
import { cn } from "@/lib/utils"

/** Links between the review queues the viewer can work on, each with what's waiting. */
export async function ReviewTabs({ role, current }: { role: Role; current: "submissions" | "stories" | "reports" }) {
  const tabs = [
    can(role, { point: ["screen"] }) && {
      key: "submissions",
      label: "Submissions",
      href: "/admin/review/submissions",
      count: getSubmissionCount(),
    },
    can(role, { story: ["review"] }) && {
      key: "stories",
      label: "Stories",
      href: "/admin/review/stories",
      count: getReviewCount(),
    },
    can(role, { report: ["moderate"] }) && {
      key: "reports",
      label: "Reports",
      href: "/admin/review/reports",
      count: getModerationCount(),
    },
  ].filter((t) => !!t)
  if (tabs.length < 2) return null
  const counts = await Promise.all(tabs.map((t) => t.count))
  return (
    <nav aria-label="Review queues" className="mb-6 flex gap-1 border-b">
      {tabs.map((t, i) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === current ? "page" : undefined}
          className={cn(
            "-mb-px flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground",
            t.key === current ? "border-primary text-foreground" : "border-transparent",
          )}
        >
          {t.label}
          <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">{counts[i]}</span>
        </Link>
      ))}
    </nav>
  )
}
