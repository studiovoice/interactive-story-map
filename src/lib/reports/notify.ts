import "server-only"

import { APP_NAME } from "@/lib/auth/config"
import { escapeHtml, sendEmail, type Email } from "@/lib/auth/email"
import { can, isRole } from "@/lib/auth/permissions"
import { users } from "@/lib/data/drizzle/auth-schema"
import { getDb } from "@/lib/data/drizzle/client"
import { REPORT_REASONS, type ReportReason, type ReportTarget } from "@/lib/domain/schema"

export type TakenDown = { target: ReportTarget; title: string; reason: ReportReason; queueUrl: string }

/**
 * The email to moderators when reports take something down, so a hold doesn't sit unseen. Nothing
 * about who reported it, and not the report's text (email is less safe than the queue).
 */
export function takenDownEmail(to: string, { target, title, reason, queueUrl }: TakenDown): Email {
  const what = target.type === "point" ? "A point" : "A story"
  const why = REPORT_REASONS[reason].label
  return {
    to,
    subject: `${what} was taken down after a report: ${title}`,
    text:
      `${what} on ${APP_NAME} was taken down after a report.\n\n` +
      `"${title}"\nLatest reason: ${why}\n\n` +
      `It's hidden from the public until a moderator decides. Review it at ${queueUrl}`,
    html:
      `<p>${what} on ${escapeHtml(APP_NAME)} was taken down after a report.</p>` +
      `<p><strong>${escapeHtml(title)}</strong><br>Latest reason: ${escapeHtml(why)}</p>` +
      `<p>It's hidden from the public until a moderator decides. <a href="${escapeHtml(queueUrl)}">Review it</a>.</p>`,
  }
}

/** Emails every staff member who may moderate (not banned). Failures are logged, never thrown. */
export async function notifyTakenDown(item: TakenDown): Promise<void> {
  try {
    const rows = await getDb().select({ email: users.email, role: users.role, banned: users.banned }).from(users)
    const to = rows.filter((r) => !r.banned && isRole(r.role) && can(r.role, { report: ["moderate"] }))
    const results = await Promise.allSettled(to.map((r) => sendEmail(takenDownEmail(r.email, item))))
    for (const r of results) if (r.status === "rejected") console.error("Couldn't email a moderator:", r.reason)
  } catch (err) {
    console.error("Couldn't email moderators about a takedown:", err)
  }
}
