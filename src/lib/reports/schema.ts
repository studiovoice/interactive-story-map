/**
 * The report form: what the browser sends. Pure (zod only), so the form and the action share it.
 */
import { z } from "zod"
import { reportReasonSchema, reportTargetTypes } from "@/lib/domain/schema"

export const REPORT_MIN_LENGTH = 20
export const REPORT_MAX_LENGTH = 2000

export const reportFormSchema = z.object({
  target: z.object({ type: z.enum(reportTargetTypes), id: z.string().min(1).max(100) }),
  /** The file it's about, for a point with several; null for the whole point (or a story). */
  mediaId: z.string().min(1).max(100).nullable().default(null),
  reason: reportReasonSchema,
  justification: z
    .string()
    .trim()
    .min(REPORT_MIN_LENGTH, "Tell us what's wrong in a sentence or two")
    .max(REPORT_MAX_LENGTH, `Please keep it under ${REPORT_MAX_LENGTH} characters`),
  /** Turnstile's token; staff don't need one. */
  captchaToken: z.string().max(2048).optional(),
})
export type ReportForm = z.input<typeof reportFormSchema>
