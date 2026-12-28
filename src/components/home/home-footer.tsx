import Link from "next/link"
import { GitHubIcon } from "@/components/home/github-icon"
import { HomeContainer } from "@/components/home/section"

const link = "underline-offset-4 hover:underline"

/** Only on the home page: the map and the player fill the window. */
export function HomeFooter() {
  return (
    <footer className="border-t">
      <HomeContainer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-6 text-sm">
        <p className="text-muted-foreground">
          Built by the{" "}
          <a
            href="https://github.com/studiovoice"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-foreground underline underline-offset-4"
          >
            <GitHubIcon className="mr-1.5 ml-1 inline-block size-4 align-[-0.15em]" />
            VOICE team and community
          </a>
          .
        </p>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2">
          <a href="https://www.instagram.com/studiovoice_official/" target="_blank" rel="noreferrer" className={link}>
            Instagram
          </a>
          <Link href="/submit" className={link}>
            Share something
          </Link>
          <Link href="/terms" className={link}>
            Terms
          </Link>
          <Link href="/privacy" className={link}>
            Privacy
          </Link>
        </nav>
      </HomeContainer>
    </footer>
  )
}
