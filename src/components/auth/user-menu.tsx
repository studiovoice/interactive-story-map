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
import { cn } from "@/lib/utils"

/** /sign-in, coming back here afterwards. */
export function signInHref(pathname: string): string {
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

/** Header: "Sign in" for the public (on phones it's in the header's menu instead), or the staff member's menu. */
export function UserMenu({ pathname }: { pathname: string }) {
  const router = useRouter()
  const { data: session, isPending } = useSession()

  if (!session) {
    return (
      <>
        {/* While the session loads: "Sign in" right away, or the account menu's space if staff were here last. */}
        {isPending && <div className="hidden size-8 in-data-staff:block" aria-hidden />}
        {pathname !== "/sign-in" && (
          <SignInButton pathname={pathname} className={cn(isPending && "in-data-staff:hidden")} />
        )}
      </>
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

/**
 * Same size and shape as Share beside it, outlined where Share is filled. A stronger border and
 * full-strength text than the default outline, so it reads in light and dark.
 */
function SignInButton({ pathname, className }: { pathname: string; className?: string }) {
  return (
    <Button
      asChild
      variant="outline"
      size="sm"
      className={cn(
        "border-foreground/25 text-foreground hover:border-foreground/40 max-sm:hidden dark:border-foreground/25 dark:hover:border-foreground/40",
        className,
      )}
    >
      <Link href={signInHref(pathname)}>
        <LogInIcon />
        Sign in
      </Link>
    </Button>
  )
}
