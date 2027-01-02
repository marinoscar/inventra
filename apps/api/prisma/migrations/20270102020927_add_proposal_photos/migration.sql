-- AlterTable
ALTER TABLE "capture_sessions" ADD COLUMN     "subject" VARCHAR(7) NOT NULL DEFAULT 'several';

-- AlterTable
ALTER TABLE "proposals" ADD COLUMN     "photo_reading" VARCHAR(10),
ADD COLUMN     "sources" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "proposal_photos" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "proposal_id" UUID NOT NULL,
    "photo_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "box" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "proposal_photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "proposal_photos_org_id_photo_id_idx" ON "proposal_photos"("org_id", "photo_id");

-- CreateIndex
CREATE UNIQUE INDEX "proposal_photos_org_id_proposal_id_photo_id_key" ON "proposal_photos"("org_id", "proposal_id", "photo_id");

-- AddForeignKey
ALTER TABLE "proposal_photos" ADD CONSTRAINT "proposal_photos_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_photos" ADD CONSTRAINT "proposal_photos_org_id_proposal_id_fkey" FOREIGN KEY ("org_id", "proposal_id") REFERENCES "proposals"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "proposal_photos" ADD CONSTRAINT "proposal_photos_org_id_photo_id_fkey" FOREIGN KEY ("org_id", "photo_id") REFERENCES "capture_photos"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- Hand-written from here: what Prisma cannot express.
ALTER TABLE "capture_sessions" ADD CONSTRAINT "capture_sessions_subject_check" CHECK ("subject" IN ('one', 'several'));
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_photo_reading_check" CHECK ("photo_reading" IN ('reading', 'failed'));

ALTER TABLE "proposal_photos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "proposal_photos" FORCE ROW LEVEL SECURITY;
CREATE POLICY "proposal_photos_org_isolation" ON "proposal_photos"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

-- A proposal can have several photos. When its main one is deleted (with its
-- evidence) and another is left, the next one becomes the main one, so that the
-- cascade on "photo_id" only takes an item that has no other photo. Skipped
-- while the whole capture is being deleted.
CREATE FUNCTION "capture_photos_keep_proposals"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "capture_sessions" s WHERE s."id" = OLD."session_id") THEN
    UPDATE "proposals" p
       SET ("photo_id", "box") = (
             SELECT pp."photo_id", pp."box" FROM "proposal_photos" pp
               JOIN "capture_photos" c ON c."id" = pp."photo_id"
              WHERE pp."org_id" = p."org_id" AND pp."proposal_id" = p."id" AND pp."photo_id" <> OLD."id"
              ORDER BY pp."position", pp."photo_id" LIMIT 1)
     WHERE p."org_id" = OLD."org_id" AND p."photo_id" = OLD."id"
       AND EXISTS (SELECT 1 FROM "proposal_photos" pp
                     JOIN "capture_photos" c ON c."id" = pp."photo_id"
                    WHERE pp."org_id" = p."org_id" AND pp."proposal_id" = p."id" AND pp."photo_id" <> OLD."id");
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER "capture_photos_keep_proposals" BEFORE DELETE ON "capture_photos"
  FOR EACH ROW EXECUTE FUNCTION "capture_photos_keep_proposals"();

-- Every proposal made before keeps its photo, and the photo of its label.
BEGIN;
SELECT set_config('app.rls_bypass', 'on', true);
INSERT INTO "proposal_photos" ("id", "org_id", "proposal_id", "photo_id", "position", "box", "created_at", "updated_at")
SELECT gen_random_uuid(), p."org_id", p."id", p."photo_id", 1, p."box", p."created_at", CURRENT_TIMESTAMP
  FROM "proposals" p
 WHERE p."photo_id" IS NOT NULL;
INSERT INTO "proposal_photos" ("id", "org_id", "proposal_id", "photo_id", "position", "box", "created_at", "updated_at")
SELECT gen_random_uuid(), p."org_id", p."id", c."id", 2, NULL, p."created_at", CURRENT_TIMESTAMP
  FROM "proposals" p
  JOIN "capture_photos" c ON c."org_id" = p."org_id" AND c."id" = p."label_photo_id"
 WHERE p."label_photo_id" IS DISTINCT FROM p."photo_id";
COMMIT;
