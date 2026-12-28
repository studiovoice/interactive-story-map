import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/** The width and side padding every part of the home page lines up on. */
export function HomeContainer({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-14", className)}>{children}</div>
}

/** The small line above a heading: "— The archive". */
export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-3 font-mono text-xs tracking-widest text-muted-foreground uppercase">
      <span aria-hidden className="h-px w-7 shrink-0 bg-map" />
      {children}
    </p>
  )
}

export function SectionHeading({ children }: { children: ReactNode }) {
  return <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-5xl">{children}</h2>
}
