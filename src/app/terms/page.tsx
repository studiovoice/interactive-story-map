import type { Metadata } from "next"
import { PageContainer, PageHeader } from "@/components/page-header"
import { TERMS, TERMS_VERSION } from "@/lib/submissions/terms"

export const metadata: Metadata = { title: "Submission terms", robots: { index: false } }

/** What people agree to when they submit. Static: the text is in lib/submissions/terms.ts. */
export default function TermsPage() {
  return (
    <PageContainer className="max-w-2xl">
      <PageHeader
        title="Submission terms"
        description="What you agree to when you share something with VOICE. This is a draft and will change before launch."
        eyebrow={`Version ${TERMS_VERSION}`}
      />
      <div className="flex flex-col gap-8">
        {TERMS.map((section) => (
          <section key={section.heading}>
            <h2 className="mb-2 text-lg font-semibold">{section.heading}</h2>
            <ul className="list-disc space-y-2 pl-5 text-muted-foreground">
              {section.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </PageContainer>
  )
}
