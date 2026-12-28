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
  RouteIcon,
  SettingsIcon,
  type LucideIcon,
} from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useRef, useState, type ReactNode } from "react"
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
import { useSession, useViewerRole } from "@/lib/auth/client"
import { saveStaffHint } from "@/lib/auth/staff-hint"
import { cn } from "@/lib/utils"

type NavItem = {
  href: string
  label: string
  icon: LucideIcon
  for?: "public" | "staff"
  match: (pathname: string) => boolean
}

/**
 * `for`: who gets the link; everyone if left out. The public pages (Stories, Browse) have a staff counterpart
 * (Collections, Pool), so staff get only that one: it links to the public page.
 */
const NAV: NavItem[] = [
  { href: "/map", label: "Map", icon: MapIcon, match: (p) => p.startsWith("/map") },
  {
    href: "/stories",
    label: "Stories",
    icon: RouteIcon,
    for: "public",
    match: (p) => p.startsWith("/stories"),
  },
  {
    href: "/browse",
    label: "Browse",
    icon: LayoutGridIcon,
    for: "public",
    match: (p) => p.startsWith("/browse"),
  },
  { href: "/points", label: "Pool", icon: MapPinIcon, for: "staff", match: (p) => p.startsWith("/points") },
  {
    href: "/collections",
    label: "Collections",
    icon: FolderOpenIcon,
    for: "staff",
    match: (p) => p.startsWith("/collections"),
  },
]

const navFor = (staff: boolean) => NAV.filter((item) => !item.for || item.for === (staff ? "staff" : "public"))

/**
 * While the session loads, the header has both sets of links, and CSS shows the one for whoever was here last
 * (`data-staff` on <html>, see staff-hint.ts).
 */
const WHILE_LOADING = { public: "in-data-staff:hidden", staff: "hidden in-data-staff:inline-flex" }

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
  const role = useViewerRole()
  const { isPending: loading } = useSession()
  const staff = role !== null
  useEffect(() => {
    if (!loading) saveStaffHint(role)
  }, [loading, role])
  return (
    // Equal side columns center the nav; when space is tight they give way instead of overlapping it.
    <header className="sticky top-0 z-40 grid h-14 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b bg-background/90 px-3 backdrop-blur sm:gap-4 sm:px-4">
      <Link href="/" className="justify-self-start">
        {/* max-w-none: images shrink to fit by default, which squashes the logo when the row is full. */}
        <Logo className="h-5 max-w-none sm:h-7" />
      </Link>
      <nav className="flex items-center gap-1 max-sm:hidden">
        {(loading ? NAV : navFor(staff)).map((item) => (
          <NavButton
            key={item.href}
            item={item}
            pathname={pathname}
            className={loading && item.for ? WHILE_LOADING[item.for] : undefined}
          />
        ))}
        {(loading || staff) && <div className={cn("contents", loading && "not-in-data-staff:hidden")}>{adminNav}</div>}
      </nav>
      {/* col-start-3: stays on the right when the nav is hidden. */}
      <div className="col-start-3 flex items-center gap-1 justify-self-end">
        <SettingsMenu className="max-sm:hidden" />
        <UserMenu pathname={pathname} />
        {/* The public submission form. Staff add points from the Pool instead (/submit still works for them). */}
        {!staff && (
          <Button
            asChild
            size="sm"
            variant={pathname.startsWith("/submit") ? "secondary" : "default"}
            className={cn("ml-1", loading && WHILE_LOADING.public)}
          >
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

/** The nav, settings and sign-in as a menu, on phones. The staff account menu stays in the header. */
function NavMenu({ staff, pathname, adminMenu }: { staff: boolean; pathname: string; adminMenu?: ReactNode }) {
  const { data: session, isPending } = useSession()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={trigger} variant="ghost" size="icon" aria-label="Menu" className="sm:hidden">
            <MenuIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {navFor(staff).map(({ href, label, icon: Icon, match }) => (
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

/** Underlines the current page's link, on the header's bottom edge. The phone menu shades its row instead. */
const CURRENT_PAGE =
  "relative text-foreground after:absolute after:inset-x-0 after:-bottom-3.75 after:h-0.5 after:bg-foreground"

function NavButton({
  item: { href, label, icon: Icon, match },
  pathname,
  className,
}: {
  item: NavItem
  pathname: string
  className?: string
}) {
  return (
    <Button
      asChild
      variant="ghost"
      size="sm"
      className={cn("text-muted-foreground", match(pathname) && CURRENT_PAGE, className)}
    >
      <Link href={href} aria-current={match(pathname) ? "page" : undefined}>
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
    <Button asChild variant="ghost" size="sm" className={cn("text-muted-foreground", active && CURRENT_PAGE)}>
      <Link href={href} aria-label={`Review: ${count} waiting`} aria-current={active ? "page" : undefined}>
        <InboxIcon />
        Review
        <ReviewCount count={count} />
      </Link>
    </Button>
  )
}

/**
 * Holds Review's place until its count arrives, for staff who had it last time (see staff-hint.ts). Doesn't
 * read the pathname: it's also in the header's own fallback, which can't.
 */
export function ReviewNavLoading() {
  return (
    <Button
      asChild
      variant="ghost"
      size="sm"
      className="hidden text-muted-foreground in-data-[staff=reviewer]:inline-flex"
    >
      <Link href="/admin/review/submissions">
        <InboxIcon />
        Review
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
