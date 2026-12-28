import type { Metadata } from "next"
import { LegalPage } from "@/components/legal-page"
import { TERMS, TERMS_VERSION } from "@/lib/legal/terms"

export const metadata: Metadata = { title: "Terms of service" }

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of service"
      description="The rules for using VOICE Platform, and what you agree to when you share something."
      updated={TERMS_VERSION}
      sections={TERMS}
      also={{ href: "/privacy", label: "privacy policy" }}
    />
  )
}
