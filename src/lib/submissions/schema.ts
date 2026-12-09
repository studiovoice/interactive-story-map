/**
 * What the public form may send: a subset of a point (no tags, contributor or staff fields) plus
 * the files from its upload ticket and the terms checkbox. Pure: the form and the server share it.
 */
import { z } from "zod"
import { idSchema, mediaKindSchema, pointInputSchema, sourcingTypeSchema, webUrlSchema } from "@/lib/domain/schema"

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
    language: true,
    textSourceUrl: true,
  })
  .extend({
    /** Uploads from this submission's ticket, in order. Their type is read from the bucket. */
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
      .max(20, "Up to 20 files")
      .default([]),
    agreedToTerms: z.literal(true, { error: "Agree to the terms to send your submission" }),
  })
export type PublicSubmission = z.input<typeof publicSubmissionSchema>
