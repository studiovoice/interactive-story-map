import Link from "next/link"
import { PageContainer, PageHeader } from "@/components/page-header"
import { CONTACT, type LegalSection } from "@/lib/legal/types"
import { formatDate, parseLocal } from "@/lib/time"

const link = "text-foreground underline underline-offset-4"

/** The terms and the privacy policy: headed lists, ending with how to reach us. Their text is in lib/legal. */
export function LegalPage({
  title,
  description,
  updated,
  sections,
  also,
}: {
  title: string
  description: string
  /** YYYY-MM-DD */
  updated: string
  sections: LegalSection[]
  /** The other page. */
  also: { href: string; label: string }
}) {
  return (
    <PageContainer className="max-w-2xl">
      <PageHeader
        title={title}
        description={description}
        eyebrow={
          <p className="text-sm text-muted-foreground">Last updated {formatDate(parseLocal(`${updated}T00:00`)!)}</p>
        }
      />
      <div className="flex flex-col gap-8">
        {sections.map((section) => (
          <section key={section.heading}>
            <h2 className="mb-2 text-lg font-semibold">{section.heading}</h2>
            <ul className="list-disc space-y-2 pl-5 text-muted-foreground">
              {section.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </section>
        ))}
        <section>
          <h2 className="mb-2 text-lg font-semibold">Contact</h2>
          <p className="text-muted-foreground">
            Questions or requests? Reach the VOICE team at{" "}
            <a href={CONTACT.href} target="_blank" rel="noreferrer" className={link}>
              {CONTACT.label}
            </a>
            . See also our{" "}
            <Link href={also.href} className={link}>
              {also.label}
            </Link>
            .
          </p>
        </section>
      </div>
    </PageContainer>
  )
}
