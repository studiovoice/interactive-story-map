import type { Metadata } from "next"
import { Suspense } from "react"
import { PageContainer, PageHeader } from "@/components/page-header"
import { PageLoading } from "@/components/page-loading"
import { SubmissionForm } from "@/components/submit/submission-form"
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
  const { issues } = await getVocab()
  return <SubmissionForm issues={issues} siteKey={turnstileSiteKey()} />
}
