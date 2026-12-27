"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { fuzzyNote } from "@/lib/location"
import { cn } from "@/lib/utils"
import type { PointLike } from "./points-layer"

/**
 * A row in a stack's list, all optional: a small picture, a second line, and a solid or hollow dot
 * matching the map's (`label` says what it means).
 */
export type StackItem = { icon?: ReactNode; subtitle?: string; dot?: { filled: boolean; label: string } }

/** Half the stack list's width (w-64), to keep it inside the map. */
const LIST_HALF_WIDTH = 128

/** The points of a stack, to pick one. Above the dot, or below it near the top of the map. */
export function StackList<P extends PointLike>({
  at,
  width,
  points,
  label,
  item,
  isLit,
  onPick,
  onClose,
}: {
  at: { x: number; y: number }
  width: number
  points: P[]
  label: (p: P) => string
  item?: (p: P) => StackItem
  isLit: (p: P) => boolean
  onPick: (p: P) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.querySelector("button")?.focus({ preventScroll: true })
  }, [])
  const below = at.y < 220
  const left = Math.min(Math.max(at.x, LIST_HALF_WIDTH + 8), Math.max(width - LIST_HALF_WIDTH - 8, LIST_HALF_WIDTH + 8))
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`${points.length} points at this spot`}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return
        e.stopPropagation()
        onClose()
      }}
      className={cn(
        "absolute z-[6] flex max-h-64 w-64 -translate-x-1/2 flex-col overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg",
        !below && "-translate-y-full",
      )}
      style={{ left, top: below ? at.y + 16 : at.y - 16 }}
    >
      <div className="border-b px-3 py-1.5 text-xs font-medium text-muted-foreground">
        {points.length} points at this spot
      </div>
      <ul className="overflow-y-auto p-1">
        {points.map((p) => {
          const extra = item?.(p)
          const subtitle = [extra?.subtitle, fuzzyNote(p)].filter(Boolean).join(" · ")
          return (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onPick(p)}
                aria-current={isLit(p) || undefined}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted aria-[current]:bg-primary/10"
              >
                {extra?.icon && (
                  <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-[5px] bg-muted text-muted-foreground">
                    {extra.icon}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{label(p)}</span>
                  {subtitle && <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>}
                </span>
                {extra?.dot && (
                  <span
                    role="img"
                    title={extra.dot.label}
                    aria-label={extra.dot.label}
                    className={cn(
                      "size-2.5 shrink-0 rounded-full",
                      extra.dot.filled ? "bg-map" : "border-[1.5px] border-map",
                    )}
                  />
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
