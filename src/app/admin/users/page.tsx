import type { Metadata } from "next"
import { Suspense } from "react"
import { NotAllowed } from "@/components/auth/not-allowed"
import { PageContainer, PageHeader } from "@/components/page-header"
import { PageLoading } from "@/components/page-loading"
import { InviteDialog } from "@/components/users/invite-dialog"
import { StaffTable } from "@/components/users/staff-table"
import { googleSignInEnabled, signInCodeMinutes, signInDelivery } from "@/lib/auth/config"
import { requireStaff } from "@/lib/auth/page"
import { can } from "@/lib/auth/permissions"
import { listStaffAccounts } from "@/lib/auth/staff"

export const metadata: Metadata = { title: "Staff" }

export default function StaffPage() {
  return (
    <PageContainer>
      <Suspense fallback={<PageLoading />}>
        <Staff />
      </Suspense>
    </PageContainer>
  )
}

async function Staff() {
  const viewer = await requireStaff("/admin/users")
  if (!can(viewer.role, { user: ["list"] })) return <NotAllowed what="managing staff" />
  const accounts = await listStaffAccounts()
  const delivery = signInDelivery()
  const codeMinutes = signInCodeMinutes(delivery)
  return (
    <>
      <PageHeader
        title="Staff"
        description="Everyone who can sign in. Inviting people, changing roles and disabling accounts need a sign-in from the last day."
        actions={<InviteDialog delivery={delivery} codeMinutes={codeMinutes} google={googleSignInEnabled()} />}
      />
      <StaffTable accounts={accounts} viewerId={viewer.id} delivery={delivery} codeMinutes={codeMinutes} />
    </>
  )
}
