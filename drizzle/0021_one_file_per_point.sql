-- A point now holds at most one file. A point with several is split: it keeps its first file, and
-- every other file becomes a new point with a copy of the original's fields (title, place, time,
-- labels, status…). Stories keep using the original point; the copies start in no story.

-- One row per extra file: a full copy of its point, plus what's needed to move things over.
CREATE TEMP TABLE "point_splits" AS
SELECT p.*, p."id" AS "original_id", f."elem" AS "file", f."pos" AS "file_pos"
FROM "points" p, jsonb_array_elements(p."media") WITH ORDINALITY AS f("elem", "pos")
WHERE f."pos" > 1;--> statement-breakpoint
-- New ids in the app's format ("pt_" + 12 characters from [0-9a-z]; hex is a subset).
UPDATE "point_splits" SET
  "id" = 'pt_' || substr(md5(random()::text || clock_timestamp()::text || "file_pos"::text), 1, 12),
  "media" = jsonb_build_array("file"),
  "updated_at" = now();--> statement-breakpoint
CREATE TEMP TABLE "point_split_files" AS
SELECT "id" AS "new_id", "original_id", "file" ->> 'id' AS "media_id" FROM "point_splits";--> statement-breakpoint
ALTER TABLE "point_splits" DROP COLUMN "original_id", DROP COLUMN "file", DROP COLUMN "file_pos";--> statement-breakpoint
INSERT INTO "points" SELECT * FROM "point_splits";--> statement-breakpoint
-- Processing jobs for a moved file follow it to its new point.
UPDATE "jobs" j SET "payload" = j."payload" || jsonb_build_object('pointId', s."new_id")
FROM "point_split_files" s
WHERE j."kind" = 'media.process' AND j."payload" ->> 'pointId' = s."original_id" AND j."payload" ->> 'mediaId' = s."media_id";--> statement-breakpoint
-- So do reports about a moved file.
UPDATE "reports" r SET "point_id" = s."new_id"
FROM "point_split_files" s
WHERE r."point_id" = s."original_id" AND r."media_id" = s."media_id";--> statement-breakpoint
UPDATE "points" SET "media" = jsonb_build_array("media" -> 0), "updated_at" = now()
WHERE jsonb_array_length("media") > 1;--> statement-breakpoint
DROP TABLE "point_splits";--> statement-breakpoint
DROP TABLE "point_split_files";
