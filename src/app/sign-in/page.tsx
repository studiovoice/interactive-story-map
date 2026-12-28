import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { SignInForm } from "@/components/auth/sign-in-form"
import { FreshOnNavigate } from "@/components/fresh-on-navigate"
import { PageContainer } from "@/components/page-header"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { googleSignInEnabled, signInDelivery } from "@/lib/auth/config"

export const metadata: Metadata = { title: "Sign in", robots: { index: false } }

export default function SignInPage() {
  return (
    // Set from the top, not centered, so the heading stays put when the form changes size.
    <PageContainer className="max-w-md py-12 sm:py-24">
      <Card className="gap-2 px-6 py-8 sm:px-10 sm:py-10">
        <h1 className="text-center text-2xl font-semibold tracking-tight">Sign in</h1>
        {/* The form reads ?next= (URL data), so it sits behind a boundary. */}
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          {/* Opened from a link, it starts over (Google first, nothing typed); Back keeps what was there. */}
          <FreshOnNavigate>
            <SignInForm delivery={signInDelivery()} google={googleSignInEnabled()} />
          </FreshOnNavigate>
        </Suspense>
      </Card>
      <p className="mt-5 text-center text-xs text-balance text-muted-foreground">
        Just visiting? No account needed to{" "}
        <Link href="/submit" className="underline underline-offset-4 hover:text-foreground">
          share something
        </Link>{" "}
        or{" "}
        <Link href="/map" className="underline underline-offset-4 hover:text-foreground">
          explore the map
        </Link>
        .
      </p>
    </PageContainer>
  )
}
