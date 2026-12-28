import type { Metadata } from "next"
import { LegalPage } from "@/components/legal-page"
import { PRIVACY, PRIVACY_UPDATED } from "@/lib/legal/privacy"

export const metadata: Metadata = { title: "Privacy policy" }

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      description="What VOICE Platform collects, why, who sees it and how long we keep it."
      updated={PRIVACY_UPDATED}
      sections={PRIVACY}
      also={{ href: "/terms", label: "terms of service" }}
    />
  )
}
