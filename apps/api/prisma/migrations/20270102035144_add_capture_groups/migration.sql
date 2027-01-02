-- AlterTable
ALTER TABLE "capture_photos" ADD COLUMN     "group_id" UUID;

-- AlterTable
ALTER TABLE "proposals" ADD COLUMN     "group_id" UUID;

-- CreateTable
CREATE TABLE "capture_groups" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "status" VARCHAR(7) NOT NULL DEFAULT 'waiting',
    "failure_code" VARCHAR(40),
    "model" VARCHAR(120),
    "cost_usd" DECIMAL(12,6),
    "dropped" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "capture_groups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "capture_groups_org_id_id_key" ON "capture_groups"("org_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "capture_groups_org_id_session_id_position_key" ON "capture_groups"("org_id", "session_id", "position");

-- CreateIndex
CREATE INDEX "capture_photos_org_id_group_id_idx" ON "capture_photos"("org_id", "group_id");

-- CreateIndex
CREATE INDEX "proposals_org_id_group_id_idx" ON "proposals"("org_id", "group_id");

-- AddForeignKey
ALTER TABLE "capture_groups" ADD CONSTRAINT "capture_groups_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capture_groups" ADD CONSTRAINT "capture_groups_org_id_session_id_fkey" FOREIGN KEY ("org_id", "session_id") REFERENCES "capture_sessions"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "capture_photos" ADD CONSTRAINT "capture_photos_org_id_group_id_fkey" FOREIGN KEY ("org_id", "group_id") REFERENCES "capture_groups"("org_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_org_id_group_id_fkey" FOREIGN KEY ("org_id", "group_id") REFERENCES "capture_groups"("org_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Hand-written from here: what Prisma cannot express.
ALTER TABLE "capture_groups" ADD CONSTRAINT "capture_groups_status_check" CHECK ("status" IN ('waiting', 'working', 'done', 'failed'));

ALTER TABLE "capture_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "capture_groups" FORCE ROW LEVEL SECURITY;
CREATE POLICY "capture_groups_org_isolation" ON "capture_groups"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

-- Every items capture made before gets one group, in the state the capture is in:
-- its photos were looked at together. A job queued before this, which names no
-- group, reads that one.
BEGIN;
SELECT set_config('app.rls_bypass', 'on', true);
INSERT INTO "capture_groups" ("id", "org_id", "session_id", "position", "status", "failure_code", "model", "cost_usd", "created_at", "updated_at")
SELECT gen_random_uuid(), s."org_id", s."id", 1,
       CASE s."status" WHEN 'processing' THEN 'waiting' WHEN 'failed' THEN 'failed' ELSE 'done' END,
       s."failure_code", s."model", s."cost_usd", s."created_at", CURRENT_TIMESTAMP
  FROM "capture_sessions" s
 WHERE s."purpose" = 'items';
UPDATE "capture_photos" c SET "group_id" = g."id"
  FROM "capture_groups" g
 WHERE g."org_id" = c."org_id" AND g."session_id" = c."session_id" AND NOT c."is_label";
UPDATE "proposals" p SET "group_id" = g."id"
  FROM "capture_groups" g
 WHERE g."org_id" = p."org_id" AND g."session_id" = p."session_id";
COMMIT;
