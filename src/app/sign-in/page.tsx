import type { Metadata } from "next"
import Link from "next/link"
import { LockIcon } from "lucide-react"
import { Suspense } from "react"
import { SignInForm } from "@/components/auth/sign-in-form"
import { PageContainer } from "@/components/page-header"
import { Skeleton } from "@/components/ui/skeleton"
import { googleSignInEnabled, signInDelivery } from "@/lib/auth/config"

export const metadata: Metadata = { title: "Staff sign-in", robots: { index: false } }

export default function SignInPage() {
  return (
    <PageContainer className="flex max-w-sm flex-1 flex-col justify-center gap-6 py-10">
      <div className="text-center">
        <p className="text-sm text-muted-foreground">VOICE Platform</p>
        <h1 className="mt-1 flex items-center justify-center gap-2 text-2xl font-semibold tracking-tight">
          <LockIcon className="size-5 text-muted-foreground" aria-hidden />
          Staff sign-in
        </h1>
      </div>
      {/* The form reads ?next= (URL data), so it sits behind a boundary. */}
      <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
        <SignInForm delivery={signInDelivery()} google={googleSignInEnabled()} />
      </Suspense>
      <p className="text-center text-xs text-balance text-muted-foreground">
        Not staff? You don&apos;t need an account to{" "}
        <Link href="/submit" className="font-medium text-foreground underline-offset-4 hover:underline">
          share a story
        </Link>{" "}
        or{" "}
        <Link href="/map" className="font-medium text-foreground underline-offset-4 hover:underline">
          explore the map
        </Link>
        .
      </p>
    </PageContainer>
  )
}
