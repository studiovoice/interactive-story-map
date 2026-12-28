"use client"

import { FolderOpenIcon, InboxIcon, LayoutGridIcon, MapIcon, MapPinIcon, PlusIcon } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { UserMenu } from "@/components/auth/user-menu"
import { Logo } from "@/components/logo"
import { SettingsMenu } from "@/components/settings-menu"
import { Separator } from "@/components/ui/separator"
import { useViewerRole } from "@/lib/auth/client"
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

/** `adminNav`: links that need server data (the review queue's count), rendered on the server. */
export function AppHeader({ pathname: fixed, adminNav }: { pathname?: string; adminNav?: ReactNode }) {
  return fixed === undefined ? <HeaderWithPath adminNav={adminNav} /> : <Header pathname={fixed} adminNav={adminNav} />
}

function HeaderWithPath({ adminNav }: { adminNav?: ReactNode }) {
  return <Header pathname={usePathname()} adminNav={adminNav} />
}

function Header({ pathname, adminNav }: { pathname: string; adminNav?: ReactNode }) {
  // Points and Collections are staff pages; the public gets the map and the points list (Browse).
  const staff = useViewerRole() !== null
  return (
    // Equal side columns center the nav; when space is tight they give way instead of overlapping it.
    <header className="sticky top-0 z-40 grid h-14 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b bg-background/90 px-3 backdrop-blur sm:gap-4 sm:px-4">
      <Link href="/" className="justify-self-start">
        <Logo className="h-5 sm:h-7" />
      </Link>
      <nav className="flex items-center gap-1">
        {NAV.filter((item) => !item.staff).map((item) => (
          <NavButton key={item.href} item={item} pathname={pathname} />
        ))}
        {staff && (
          // Staff pages as their own group, after a divider.
          <div role="group" aria-label="Staff pages" className="flex items-center gap-1">
            <Separator orientation="vertical" className="mx-1 data-vertical:h-5 data-vertical:self-center" />
            {NAV.filter((item) => item.staff).map((item) => (
              <NavButton key={item.href} item={item} pathname={pathname} />
            ))}
            {adminNav}
          </div>
        )}
      </nav>
      <div className="flex items-center gap-1 justify-self-end">
        <SettingsMenu />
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
      </div>
    </header>
  )
}

function NavButton({
  item: { href, label, icon: Icon, match },
  pathname,
}: {
  item: (typeof NAV)[number]
  pathname: string
}) {
  return (
    <Button
      asChild
      variant="ghost"
      size="sm"
      className={cn("text-muted-foreground", match(pathname) && "bg-muted text-foreground")}
    >
      <Link href={href}>
        {/* Labels only on a phone, so the row fits. */}
        <Icon className="max-sm:hidden" />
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
        {count > 0 && (
          <span className="rounded-full bg-primary px-1.5 text-[11px] leading-4 font-medium text-primary-foreground tabular-nums">
            {count}
          </span>
        )}
      </Link>
    </Button>
  )
}
