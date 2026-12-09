import { ClockIcon, GlobeIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import type { StoryStatus } from "@/lib/domain/schema"

/** A story's review status, for staff (the editor, collection pages). */
export function StatusBadge({ status }: { status: StoryStatus }) {
  if (status === "published") {
    return (
      <Badge variant="secondary" className="gap-1">
        <GlobeIcon /> Published
      </Badge>
    )
  }
  if (status === "in_review") {
    return (
      <Badge variant="outline" className="gap-1 border-amber-500/50">
        <ClockIcon /> In review
      </Badge>
    )
  }
  return <Badge variant="outline">Draft</Badge>
}
