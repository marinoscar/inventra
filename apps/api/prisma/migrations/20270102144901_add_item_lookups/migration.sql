-- AlterTable
ALTER TABLE "capture_sessions" ADD COLUMN     "look_up" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "facts" ADD COLUMN     "source_url" VARCHAR(2000);

-- AlterTable
ALTER TABLE "proposals" ADD COLUMN     "lookup_id" UUID,
ADD COLUMN     "web_choice" INTEGER,
ADD COLUMN     "web_picks" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "item_lookups" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "user_id" UUID,
    "key" VARCHAR(64) NOT NULL,
    "input" JSONB NOT NULL,
    "product_id" UUID,
    "status" VARCHAR(7) NOT NULL DEFAULT 'waiting',
    "code" VARCHAR(40),
    "result" JSONB,
    "model" VARCHAR(120),
    "cost_usd" DECIMAL(12,6),
    "finished_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "item_lookups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "item_lookups_org_id_key_created_at_idx" ON "item_lookups"("org_id", "key", "created_at");

-- CreateIndex
CREATE INDEX "item_lookups_org_id_product_id_idx" ON "item_lookups"("org_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "item_lookups_org_id_id_key" ON "item_lookups"("org_id", "id");

-- AddForeignKey
ALTER TABLE "item_lookups" ADD CONSTRAINT "item_lookups_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_lookups" ADD CONSTRAINT "item_lookups_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A household sees only its own lookups.
ALTER TABLE "item_lookups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "item_lookups" FORCE ROW LEVEL SECURITY;
CREATE POLICY "item_lookups_org_isolation" ON "item_lookups"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');
