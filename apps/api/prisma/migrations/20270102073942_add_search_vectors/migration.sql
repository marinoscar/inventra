/*
  Warnings:

  - A unique constraint covering the columns `[org_id,id]` on the table `search_entries` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "search_entries" ADD COLUMN     "embedded_key" TEXT,
ADD COLUMN     "parts_hash" TEXT,
ADD COLUMN     "rejected_count" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "search_vectors" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "part" VARCHAR(16) NOT NULL,
    "model" VARCHAR(80) NOT NULL,
    "dimensions" INTEGER NOT NULL,
    "content_hash" VARCHAR(64) NOT NULL,
    "vector" BYTEA NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_vectors_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "search_vectors_org_id_model_idx" ON "search_vectors"("org_id", "model");

-- CreateIndex
CREATE UNIQUE INDEX "search_vectors_org_id_entry_id_model_part_key" ON "search_vectors"("org_id", "entry_id", "model", "part");

-- CreateIndex
CREATE UNIQUE INDEX "search_entries_org_id_id_key" ON "search_entries"("org_id", "id");

-- AddForeignKey
ALTER TABLE "search_vectors" ADD CONSTRAINT "search_vectors_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_vectors" ADD CONSTRAINT "search_vectors_org_id_entry_id_fkey" FOREIGN KEY ("org_id", "entry_id") REFERENCES "search_entries"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "search_vectors" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "search_vectors" FORCE ROW LEVEL SECURITY;
CREATE POLICY "search_vectors_org_isolation" ON "search_vectors"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

-- Entries written before have no hash of what to embed: they are written again.
BEGIN;
SELECT set_config('app.rls_bypass', 'on', true);
UPDATE "search_entries" SET "stale" = true;
COMMIT;
