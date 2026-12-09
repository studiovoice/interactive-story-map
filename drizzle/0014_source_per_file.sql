ALTER TABLE "points" DROP CONSTRAINT "points_sourcing_type_check";--> statement-breakpoint
ALTER TABLE "points" ADD COLUMN "text_source_url" text;--> statement-breakpoint
-- Where files came from moves from the point onto each file (the point's value applies to all of
-- them, unless a file already says otherwise).
UPDATE "points" p SET "media" = (
  SELECT jsonb_agg(
    jsonb_strip_nulls(jsonb_build_object('sourcingType', p."sourcing_type", 'sourceUrl', p."source_url")) || f.elem
    ORDER BY f.pos
  )
  FROM jsonb_array_elements(p."media") WITH ORDINALITY AS f(elem, pos)
)
WHERE jsonb_array_length(p."media") > 0 AND (p."sourcing_type" IS NOT NULL OR p."source_url" IS NOT NULL);--> statement-breakpoint
-- A point without files had nothing for the link to describe but its text.
UPDATE "points" SET "text_source_url" = "source_url"
WHERE jsonb_array_length("media") = 0 AND "source_url" IS NOT NULL;
