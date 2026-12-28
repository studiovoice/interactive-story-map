import { UNSIGNED } from "@/lib/guestbook"
import { cn } from "@/lib/utils"

/** A guestbook entry as a card: the whole photo (faces aren't cropped), the message and who signed it. */
export function GuestbookCard({
  photoUrl,
  message,
  name,
  footer,
  className,
}: {
  photoUrl?: string | null
  message: string
  name: string
  /** A small line at the bottom, e.g. where and when. */
  footer?: string
  className?: string
}) {
  const text = message.trim()
  return (
    <figure className={cn("border bg-card p-3 text-card-foreground shadow-lg", className)}>
      {photoUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- a local preview, or a file from our storage
        <img src={photoUrl} alt="" className="max-h-96 w-full bg-muted object-contain" />
      )}
      {text && (
        <blockquote
          className={cn(
            "px-1 pt-4 leading-snug font-medium break-words whitespace-pre-line",
            text.length > 200 ? "text-base" : photoUrl ? "text-lg" : "text-2xl",
          )}
        >
          {text}
        </blockquote>
      )}
      <figcaption className="px-1 pt-4 pb-1">
        <span className="block break-words">— {name.trim() || UNSIGNED}</span>
        {footer && <span className="mt-1 block font-mono text-xs text-muted-foreground">{footer}</span>}
      </figcaption>
    </figure>
  )
}
