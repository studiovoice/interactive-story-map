import { ArrowRightIcon, ArrowUpRightIcon, PenLineIcon } from "lucide-react"
import Link from "next/link"
import { HeroMap } from "@/components/home/hero-map"
import { HomeContainer } from "@/components/home/section"
import { Button } from "@/components/ui/button"
import { GUESTBOOK } from "@/lib/guestbook"

/** The home page's first screen: what VOICE is, and the ways in. */
export function Hero() {
  return (
    <section className="relative isolate flex min-h-[32rem] flex-col justify-center overflow-hidden border-b sm:min-h-[36rem]">
      <HeroMap className="absolute inset-0 -z-20 size-full max-sm:opacity-40" />
      {/* Fades the map out behind the text (more on narrow screens, where the text covers it). */}
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-linear-to-r from-background via-background/85 to-background/50 sm:via-background/70 sm:via-45% sm:to-transparent"
      />
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 -z-10 h-40 bg-linear-to-t from-background to-transparent"
      />

      <HomeContainer className="py-24">
        <h1 className="text-[clamp(2.25rem,6.5vw,5.5rem)] leading-[0.95] font-extrabold tracking-tighter uppercase">
          Every movement
          <br />
          leaves a trace.
        </h1>
        <p className="mt-7 max-w-md text-base leading-relaxed text-muted-foreground sm:text-lg">
          An evolving archive of people, public spaces, and collective resistance.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild className="h-11 px-5">
            <Link href="/map">
              Explore the map <ArrowRightIcon />
            </Link>
          </Button>
          {/* The dark outline style is see-through, and the route runs behind these buttons. */}
          <Button asChild variant="outline" className="h-11 px-5 dark:bg-card dark:hover:bg-muted">
            <Link href="/submit">
              Share something <ArrowUpRightIcon />
            </Link>
          </Button>
          <Button asChild variant="outline" className="h-11 px-5 dark:bg-card dark:hover:bg-muted">
            <Link href="/guestbook">
              I was at the {GUESTBOOK.placeName} <PenLineIcon />
            </Link>
          </Button>
        </div>
      </HomeContainer>
    </section>
  )
}
