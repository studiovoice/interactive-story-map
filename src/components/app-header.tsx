"use client"

import {
  FolderOpenIcon,
  InboxIcon,
  LayoutGridIcon,
  LogInIcon,
  MapIcon,
  MapPinIcon,
  MenuIcon,
  PlusIcon,
  SettingsIcon,
} from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useRef, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { signInHref, UserMenu } from "@/components/auth/user-menu"
import { Logo } from "@/components/logo"
import { SettingsDialog, SettingsMenu } from "@/components/settings-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Separator } from "@/components/ui/separator"
import { useSession, useViewerRole } from "@/lib/auth/client"
import { cn } from "@/lib/utils"

const NAV = [
  { href: "/map", label: "Map", icon: MapIcon, match: (p: string) => p.startsWith("/map") },
  { href: "/browse", label: "Browse", icon: LayoutGridIcon, match: (p: string) => p.startsWith("/browse") },
  { href: "/points", label: "Pool", icon: MapPinIcon, staff: true, match: (p: string) => p.startsWith("/points") },
  {
    href: "/collections",
    staff: true,
    label: "Collections",
    icon: FolderOpenIcon,
    match: (p: string) => p.startsWith("/collections") || p.startsWith("/stories"),
  },
]

/**
 * Links that need server data (the review queue's count), rendered on the server: `adminNav` for the row,
 * `adminMenu` for the same links in the phone menu.
 */
type AdminLinks = { adminNav?: ReactNode; adminMenu?: ReactNode }

export function AppHeader({ pathname: fixed, ...admin }: { pathname?: string } & AdminLinks) {
  return fixed === undefined ? <HeaderWithPath {...admin} /> : <Header pathname={fixed} {...admin} />
}

function HeaderWithPath(admin: AdminLinks) {
  return <Header pathname={usePathname()} {...admin} />
}

function Header({ pathname, adminNav, adminMenu }: { pathname: string } & AdminLinks) {
  // Points and Collections are staff pages; the public gets the map and the points list (Browse).
  const staff = useViewerRole() !== null
  return (
    // Equal side columns center the nav; when space is tight they give way instead of overlapping it.
    <header className="sticky top-0 z-40 grid h-14 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b bg-background/90 px-3 backdrop-blur sm:gap-4 sm:px-4">
      <Link href="/" className="justify-self-start">
        {/* max-w-none: images shrink to fit by default, which squashes the logo when the row is full. */}
        <Logo className="h-5 max-w-none sm:h-7" />
      </Link>
      <nav className="flex items-center gap-1">
        {NAV.filter((item) => !item.staff).map((item) => (
          <NavButton
            key={item.href}
            item={item}
            pathname={pathname}
            className={staff ? "max-md:hidden" : "max-sm:hidden"}
          />
        ))}
        {staff && (
          // Staff pages as their own group, after a divider.
          <div role="group" aria-label="Staff pages" className="flex items-center gap-1 max-md:hidden">
            <Separator orientation="vertical" className="mx-1 data-vertical:h-5 data-vertical:self-center" />
            {NAV.filter((item) => item.staff).map((item) => (
              <NavButton key={item.href} item={item} pathname={pathname} />
            ))}
            {adminNav}
          </div>
        )}
      </nav>
      <div className="flex items-center gap-1 justify-self-end">
        <SettingsMenu className={staff ? "max-md:hidden" : "max-sm:hidden"} />
        <UserMenu pathname={pathname} />
        {/* The public submission form. Staff add points from the Pool instead (/submit still works for them). */}
        {!staff && (
          <Button asChild size="sm" variant={pathname.startsWith("/submit") ? "secondary" : "default"} className="ml-1">
            <Link href="/submit">
              <PlusIcon />
              Share
            </Link>
          </Button>
        )}
        <NavMenu staff={staff} pathname={pathname} adminMenu={adminMenu} />
      </div>
    </header>
  )
}

/**
 * What the row has no room for, as a menu: the nav, settings and sign-in. On phones, and up to `md` for
 * staff, who have more links. Their account menu stays in the header.
 */
function NavMenu({ staff, pathname, adminMenu }: { staff: boolean; pathname: string; adminMenu?: ReactNode }) {
  const { data: session, isPending } = useSession()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={trigger}
            variant="ghost"
            size="icon"
            aria-label="Menu"
            className={staff ? "md:hidden" : "sm:hidden"}
          >
            <MenuIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {NAV.filter((item) => staff || !item.staff).map(({ href, label, icon: Icon, match }) => (
            <DropdownMenuItem key={href} asChild className={cn("min-h-10", match(pathname) && "bg-muted")}>
              <Link href={href} aria-current={match(pathname) ? "page" : undefined}>
                <Icon /> {label}
              </Link>
            </DropdownMenuItem>
          ))}
          {staff && adminMenu}
          <DropdownMenuSeparator />
          <DropdownMenuItem className="min-h-10" onSelect={() => setSettingsOpen(true)}>
            <SettingsIcon /> Settings
          </DropdownMenuItem>
          {!isPending && !session && pathname !== "/sign-in" && (
            <DropdownMenuItem asChild className="min-h-10">
              <Link href={signInHref(pathname)}>
                <LogInIcon /> Sign in
              </Link>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} returnFocusTo={trigger} />
    </>
  )
}

function NavButton({
  item: { href, label, icon: Icon, match },
  pathname,
  className,
}: {
  item: (typeof NAV)[number]
  pathname: string
  className?: string
}) {
  return (
    <Button
      asChild
      variant="ghost"
      size="sm"
      className={cn("text-muted-foreground", match(pathname) && "bg-muted text-foreground", className)}
    >
      <Link href={href}>
        <Icon />
        {label}
      </Link>
    </Button>
  )
}

/** "Review" with the number of things waiting (submissions to screen, stories to review), for admins. */
export function ReviewNavButton({ href, count }: { href: string; count: number }) {
  const active = usePathname().startsWith("/admin/review")
  return (
    <Button
      asChild
      variant="ghost"
      size="sm"
      className={cn("text-muted-foreground", active && "bg-muted text-foreground")}
    >
      <Link href={href} aria-label={`Review: ${count} waiting`}>
        <InboxIcon />
        Review
        <ReviewCount count={count} />
      </Link>
    </Button>
  )
}

/** The same link in the phone menu. */
export function ReviewMenuItem({ href, count }: { href: string; count: number }) {
  const active = usePathname().startsWith("/admin/review")
  return (
    <DropdownMenuItem asChild className={cn("min-h-10", active && "bg-muted")}>
      <Link href={href} aria-label={`Review: ${count} waiting`} aria-current={active ? "page" : undefined}>
        <InboxIcon />
        Review
        <ReviewCount count={count} className="ml-auto" />
      </Link>
    </DropdownMenuItem>
  )
}

function ReviewCount({ count, className }: { count: number; className?: string }) {
  if (count === 0) return null
  return (
    <span
      className={cn(
        "rounded-md bg-primary px-1.5 text-[11px] leading-4 font-medium text-primary-foreground tabular-nums",
        className,
      )}
    >
      {count}
    </span>
  )
}
