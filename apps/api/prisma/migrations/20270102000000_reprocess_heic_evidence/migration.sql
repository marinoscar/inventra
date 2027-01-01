-- HEIC photos are decoded now (#105): the ones given up on are tried again.
-- Data only. Each gets the job the upload would have queued
-- (`evidence.preview.render`, deduplicated by `type:subjectType:subjectId`),
-- which the API's worker runs once it is up. One that is really broken fails
-- again and stays as it is.
BEGIN;

SELECT set_config('app.rls_bypass', 'on', true);

WITH retried AS (
  UPDATE "evidence" SET "preview_state" = 'pending', "updated_at" = now()
   WHERE "mime_type" = 'image/heic' AND "preview_state" = 'failed'
  RETURNING "id", "org_id"
)
INSERT INTO "jobs" ("id", "type", "subject_type", "subject_id", "dedup_key", "reason", "priority", "payload", "org_id")
SELECT gen_random_uuid(),
       'evidence.preview.render',
       'evidence',
       "id"::text,
       'evidence.preview.render:evidence:' || "id"::text,
       'backfill',
       100,
       jsonb_build_object('evidenceId', "id", 'orgId', "org_id"),
       "org_id"
  FROM retried
ON CONFLICT DO NOTHING;

COMMIT;
