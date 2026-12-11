"use client"

import { CheckIcon } from "lucide-react"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { Issue, SpaceType } from "@/lib/domain/schema"
import { cn } from "@/lib/utils"

/** The label lists, loaded on the server (`getVocab`) and passed to labelling forms. */
export type Vocab = { issues: Issue[]; spaceTypes: SpaceType[] }

/** Toggle chips for a point's issues, each with its "when to use it" note on hover. */
export function IssuePicker({
  issues,
  value,
  onChange,
  id,
}: {
  issues: Issue[]
  value: string[]
  onChange: (ids: string[]) => void
  id?: string
}) {
  const selected = new Set(value)
  return (
    <div id={id} role="group" aria-label="Issues" className="flex flex-wrap gap-1.5">
      {issues.map((issue) => {
        const on = selected.has(issue.id)
        return (
          <Tooltip key={issue.id}>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onChange(on ? value.filter((v) => v !== issue.id) : [...value, issue.id])}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition-colors",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {on && <CheckIcon className="size-3" aria-hidden />}
                {issue.label}
              </button>
            </TooltipTrigger>
            {issue.description && <TooltipContent className="max-w-xs">{issue.description}</TooltipContent>}
          </Tooltip>
        )
      })}
    </div>
  )
}

const NONE = "__none"

/**
 * One file's space type, grouped as in the list ("Streets and transportation", …). Each option
 * shows its help text; the curators' use notes are reference only and stay out of the picker.
 */
export function SpaceTypeSelect({
  id,
  spaceTypes,
  value,
  onChange,
  className,
  "aria-label": ariaLabel = "Space type",
}: {
  id?: string
  spaceTypes: SpaceType[]
  value: string | undefined
  onChange: (id: string | undefined) => void
  className?: string
  "aria-label"?: string
}) {
  const groups = new Map<string, SpaceType[]>()
  for (const t of spaceTypes) groups.set(t.group, [...(groups.get(t.group) ?? []), t])
  const current = spaceTypes.find((t) => t.id === value)
  return (
    <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? undefined : v)}>
      <SelectTrigger
        id={id}
        className={cn("w-full", className)}
        aria-label={ariaLabel}
        title={current?.helpText || undefined}
      >
        <SelectValue placeholder="Space type" />
      </SelectTrigger>
      <SelectContent className="max-w-[min(32rem,calc(100vw-2rem))]">
        <SelectItem value={NONE}>
          <span className="text-muted-foreground">No space type yet</span>
        </SelectItem>
        {[...groups].map(([group, types]) => (
          <SelectGroup key={group}>
            <SelectSeparator />
            <SelectLabel>{group}</SelectLabel>
            {types.map((t) => (
              <SelectItem key={t.id} value={t.id} description={t.helpText || undefined}>
                {t.label}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}
