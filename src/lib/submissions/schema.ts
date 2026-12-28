/**
 * What the public form may send: a subset of a point (no tags or staff fields) plus
 * the files from its upload ticket and the terms checkbox. Pure: the form and the server share it.
 */
import { z } from "zod"
import {
  idSchema,
  MAX_POINT_FILES,
  mediaKindSchema,
  pointInputSchema,
  sourcingTypeSchema,
  webUrlSchema,
} from "@/lib/domain/schema"

const agreedToTerms = z.literal(true, { error: "Agree to the terms to send your submission" })

export const publicSubmissionSchema = pointInputSchema
  .pick({
    title: true,
    description: true,
    location: true,
    locationPrecision: true,
    locationRadiusM: true,
    placeName: true,
    capturedAt: true,
    timePrecision: true,
    issueIds: true,
    textType: true,
    textSourceUrl: true,
  })
  .extend({
    /** The upload from this submission's ticket, if any. Its type is read from the bucket. */
    media: z
      .array(
        z.object({
          id: idSchema,
          kind: mediaKindSchema,
          storageKey: z.string().min(1),
          durationSec: z.number().nonnegative().optional(),
          sourcingType: sourcingTypeSchema.optional(),
          sourceUrl: webUrlSchema.optional(),
        }),
      )
      .max(MAX_POINT_FILES, "You can send one file")
      .default([]),
    agreedToTerms,
  })
export type PublicSubmission = z.input<typeof publicSubmissionSchema>

export const GUEST_NAME_MAX = 80
export const GUEST_MESSAGE_MAX = 2000

/** A guestbook entry: a photo, a message or both, and a name if they like. The server adds the place and time. */
export const guestbookEntrySchema = z
  .object({
    name: z.string().trim().max(GUEST_NAME_MAX).default(""),
    message: z.string().trim().max(GUEST_MESSAGE_MAX).default(""),
    /** The upload from this entry's ticket, if any. */
    photo: z
      .object({ id: idSchema, storageKey: z.string().min(1) })
      .nullable()
      .default(null),
    agreedToTerms,
  })
  .refine((e) => e.photo || e.message, { message: "Add a photo or write something", path: ["message"] })
export type GuestbookEntry = z.input<typeof guestbookEntrySchema>
