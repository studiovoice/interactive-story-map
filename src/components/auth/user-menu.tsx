"use client"

import { LogInIcon, LogOutIcon, UsersIcon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { signOut, useSession } from "@/lib/auth/client"
import { can, isRole, roleLabels } from "@/lib/auth/permissions"

/** /sign-in, coming back here afterwards. */
function signInHref(pathname: string): string {
  return pathname && pathname !== "/" && pathname !== "/sign-in"
    ? `/sign-in?next=${encodeURIComponent(pathname)}`
    : "/sign-in"
}

/** "Ada Lovelace" → "AL", "ada@example.org" → "A". */
function initials(name: string | null | undefined, email: string): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean)
  const letters = words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] ?? email)[0]
  return (letters ?? "?").toUpperCase()
}

/** Header: "Sign in" for the public, or the staff member's menu. The settings gear sits beside it. */
export function UserMenu({ pathname }: { pathname: string }) {
  const router = useRouter()
  const { data: session, isPending } = useSession()

  // Keep the space while the session loads, so the header doesn't jump.
  if (isPending) return <div className="size-8" aria-hidden />

  if (!session) {
    if (pathname === "/sign-in") return null
    return (
      // Same size and shape as Share beside it, outlined where Share is filled. A stronger border and
      // full-strength text than the default outline, so it reads in light and dark. Narrow screens: just the icon.
      <Button
        asChild
        variant="outline"
        size="sm"
        className="border-foreground/25 text-foreground hover:border-foreground/40 max-sm:size-7 max-sm:px-0 dark:border-foreground/25 dark:hover:border-foreground/40"
      >
        <Link href={signInHref(pathname)} aria-label="Sign in">
          <LogInIcon />
          <span className="hidden sm:inline">Sign in</span>
        </Link>
      </Button>
    )
  }

  const { name, email, role, banned } = session.user
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label={`Account: ${name || email}`}>
          <span className="grid size-7 place-items-center rounded-full bg-muted text-[11px] font-semibold">
            {initials(name, email)}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <div className="truncate text-sm font-medium text-foreground">{name}</div>
          <div className="truncate text-xs text-muted-foreground">
            {email}
            {isRole(role) && ` · ${roleLabels[role]}`}
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {!banned && isRole(role) && can(role, { user: ["list"] }) && (
          <DropdownMenuItem asChild>
            <Link href="/admin/users">
              <UsersIcon /> Staff
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onSelect={async () => {
            await signOut()
            router.refresh()
          }}
        >
          <LogOutIcon /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
