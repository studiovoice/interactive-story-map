import type { Metadata } from "next"
import { connection } from "next/server"
import { Suspense } from "react"
import { GuestbookForm } from "@/components/guestbook/guestbook-form"
import { PageContainer, PageHeader } from "@/components/page-header"
import { PageLoading } from "@/components/page-loading"
import { GUESTBOOK } from "@/lib/guestbook"
import { turnstileSiteKey } from "@/lib/submissions/captcha"

const title = `I was at the ${GUESTBOOK.placeName}`

export const metadata: Metadata = {
  title,
  description: `Sign the guestbook of the VOICE exhibition at the ${GUESTBOOK.placeName}.`,
}

/** The exhibition's guestbook: anonymous, no account, and quick to fill in on a phone. */
export default function GuestbookPage() {
  return (
    <PageContainer className="max-w-xl">
      <PageHeader title={title} description="Thank you for visiting. Sign the exhibition's guestbook." />
      <Suspense fallback={<PageLoading />}>
        <Form />
      </Suspense>
    </PageContainer>
  )
}

async function Form() {
  // The captcha key is read per request, so a build without it still works.
  await connection()
  return <GuestbookForm siteKey={turnstileSiteKey()} />
}
