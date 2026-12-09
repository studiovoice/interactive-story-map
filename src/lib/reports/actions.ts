"use server"

/*
 * Reporting a point or a story. Anyone may call it, so for the public it checks, in order: the
 * daily limits (per reporter cookie and per hashed IP), then the captcha, then that the reporter
 * can see what they report. Staff skip the limits and the captcha. The store decides whether the
 * report holds the item (see `ModerationRepository.report`).
 */
import { revalidatePath } from "next/cache"
import { cookies, headers } from "next/headers"
import { after } from "next/server"
import { z } from "zod"
import type { ActionResult } from "@/lib/actions"
import { getAudience, getViewer } from "@/lib/auth/server"
import { NotFoundError, store } from "@/lib/data"
import { verifyCaptcha } from "@/lib/submissions/captcha"
import { clientIp, hashIp } from "@/lib/submissions/ip"
import {
  newReporterId,
  readReporterId,
  REPORTER_COOKIE,
  REPORTER_COOKIE_MAX_AGE,
  reporterKey,
  staffReporterKey,
} from "./reporter"
import { reportFormSchema, type ReportForm } from "./schema"
import { notifyTakenDown } from "./notify"
import { looksLikeSpam } from "./spam"

/** Reports per person (cookie, and separately IP) a day; one per item is the store's rule. */
const REPORT_LIMIT = { max: 5, windowSeconds: 24 * 60 * 60 }

/** A refusal the reporter can act on; shown as the error message. */
class ReportError extends Error {}

export type SentReport = { status: "recorded" | "duplicate" }

export async function sendReport(input: ReportForm): Promise<ActionResult<SentReport>> {
  return guard(async () => {
    const form = reportFormSchema.parse(input)
    const viewer = await getViewer()
    const requestHeaders = await headers()
    const ip = clientIp(requestHeaders)
    const ipHash = ip ? hashIp(ip) : null

    let key: string
    if (viewer) {
      key = staffReporterKey(viewer.id)
    } else {
      const jar = await cookies()
      let id = readReporterId(jar.get(REPORTER_COOKIE)?.value)
      if (!id) {
        id = newReporterId()
        jar.set(REPORTER_COOKIE, id, {
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          maxAge: REPORTER_COOKIE_MAX_AGE,
          path: "/",
        })
      }
      key = reporterKey(id)
      // Before the captcha: cheap, and failed captchas count too.
      for (const limitKey of [`report:${key}`, `report-ip:${ipHash ?? "unknown"}`]) {
        const limit = await store.limits.hit(limitKey, REPORT_LIMIT)
        if (!limit.allowed) {
          const hours = Math.max(1, Math.ceil(limit.retryAfterSeconds / 3600))
          throw new ReportError(
            `You've sent several reports today. Please try again in ${hours} hour${hours === 1 ? "" : "s"}.`,
          )
        }
      }
      if (!(await verifyCaptcha(form.captchaToken ?? "", ip))) {
        throw new ReportError("The check that you're a person didn't go through. Please try it again.")
      }
    }

    // Only what the reporter can see: the public can't probe for hidden points or drafts.
    const audience = await getAudience()
    let title: string
    if (form.target.type === "point") {
      const detail = await store.points.detail(form.target.id, { audience })
      if (!detail) throw new ReportError("This point isn't available any more.")
      if (form.mediaId && !detail.point.media.some((m) => m.id === form.mediaId)) {
        throw new ReportError("That file isn't part of this point any more. Reload the page and try again.")
      }
      title = detail.point.title
    } else {
      const story = await store.stories.getDetail(form.target.id, { audience })
      if (!story) throw new ReportError("This story isn't available any more.")
      if (form.mediaId) throw new ReportError("Report the file from its point instead.")
      title = story.title
    }

    const outcome = await store.moderation.report({
      target: form.target,
      mediaId: form.mediaId,
      reason: form.reason,
      justification: form.justification,
      reporterKey: key,
      ipHash,
      spam: !viewer && looksLikeSpam(form.justification),
    })
    if (outcome.status === "recorded" && outcome.held) {
      // Gone from the map, lists and stories: drop cached pages, and tell moderators (after replying).
      revalidatePath("/", "layout")
      const base = process.env.BETTER_AUTH_URL ?? requestHeaders.get("origin") ?? ""
      after(() =>
        notifyTakenDown({ target: form.target, title, reason: form.reason, queueUrl: `${base}/admin/review/reports` }),
      )
    }
    return { status: outcome.status }
  })
}

async function guard<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (err) {
    if (err instanceof z.ZodError) {
      return {
        ok: false,
        error: err.issues[0]?.message ?? "Some fields are invalid",
        fieldErrors: z.flattenError(err).fieldErrors as Record<string, string[]>,
      }
    }
    if (err instanceof ReportError) return { ok: false, error: err.message }
    if (err instanceof NotFoundError) return { ok: false, error: "This isn't available any more." }
    console.error(err)
    return { ok: false, error: "Something went wrong. Please try again." }
  }
}
