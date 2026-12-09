import { InfoIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { PageContainer, PageHeader } from "@/components/page-header"
import { PageLoading } from "@/components/page-loading"
import { SubmissionForm } from "@/components/submit/submission-form"
import { Button } from "@/components/ui/button"
import { can } from "@/lib/auth/permissions"
import { getViewer } from "@/lib/auth/server"
import { getVocab } from "@/lib/queries"
import { turnstileSiteKey } from "@/lib/submissions/captcha"

// Not linked or indexed yet: it opens once uploaded files have their metadata stripped (C4 step 5).
export const metadata: Metadata = { title: "Share something", robots: { index: false } }

/** The public submission form: anonymous, no account. */
export default function SubmitPage() {
  return (
    <PageContainer>
      <PageHeader
        title="Share something"
        description="Add a place to the map: what happened there, your story, or photos and recordings. You don't need an account, and we don't ask for your name."
      />
      <Suspense fallback={<PageLoading />}>
        <Form />
      </Suspense>
    </PageContainer>
  )
}

async function Form() {
  const [{ issues }, viewer] = await Promise.all([getVocab(), getViewer()])
  return (
    <>
      {viewer && <StaffNote canAdd={can(viewer.role, { point: ["create"] })} />}
      <SubmissionForm issues={issues} siteKey={turnstileSiteKey()} />
    </>
  )
}

/**
 * Staff use the point form instead: it skips screening and has every field. This form still works
 * for them (to try it out), but what they send waits in the screening queue like anyone's.
 */
function StaffNote({ canAdd }: { canAdd: boolean }) {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border bg-muted/40 p-4 text-sm">
      <InfoIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <p className="min-w-0 flex-1">
        You&apos;re signed in as staff. This form is for the public: what you send here waits for screening like anyone
        else&apos;s. To add a point straight to the Pool, use the point form.
      </p>
      {canAdd && (
        <Button asChild size="sm">
          <Link href="/points/new">Add a point to the Pool</Link>
        </Button>
      )}
    </div>
  )
}
