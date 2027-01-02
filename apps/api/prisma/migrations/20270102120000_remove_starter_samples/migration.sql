-- Removes the starter's two sample features (issue #50).
--
-- DESTRUCTIVE: every row of "notes" and "documents" is deleted with its table,
-- and with them the grants on documents, the notes permissions, the notes
-- settings, the queued notes jobs and the "notes archived" inbox entries.
-- Neither table ever held household inventory. Back up the database first if
-- anything typed into a sample note or document is still wanted.

BEGIN;
SELECT set_config('app.rls_bypass', 'on', true);

DELETE FROM "grants" WHERE "resource_type" = 'document';
DROP TABLE "documents";
DROP TABLE "notes";

DELETE FROM "jobs" WHERE "type" = 'notes.archive' AND "status" IN ('pending', 'running');
DELETE FROM "notifications" WHERE "event_key" = 'notes.archived';
DELETE FROM "credentials" WHERE "purpose" = 'notes_webhook';
-- role_permissions rows go with them (ON DELETE CASCADE).
DELETE FROM "permissions" WHERE "name" IN ('notes:read', 'notes:write');
UPDATE "system_settings" SET "value" = ("value" - 'notes') #- '{ai,features,notes_summary}';

COMMIT;
