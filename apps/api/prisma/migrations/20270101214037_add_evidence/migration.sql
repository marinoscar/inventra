-- CreateTable
CREATE TABLE "evidence" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "storage_object_id" UUID NOT NULL,
    "sha256" VARCHAR(64) NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "title" VARCHAR(200),
    "taken_on" DATE,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evidence_links" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "evidence_id" UUID NOT NULL,
    "product_id" UUID,
    "asset_id" UUID,
    "lot_id" UUID,
    "place_id" UUID,
    "movement_id" UUID,
    "page" INTEGER,
    "region" JSONB,
    "field" VARCHAR(80),
    "is_main" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "evidence_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "evidence_org_id_created_at_idx" ON "evidence"("org_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "evidence_org_id_id_key" ON "evidence"("org_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "evidence_org_id_sha256_key" ON "evidence"("org_id", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "evidence_org_id_storage_object_id_key" ON "evidence"("org_id", "storage_object_id");

-- CreateIndex
CREATE INDEX "evidence_links_org_id_evidence_id_idx" ON "evidence_links"("org_id", "evidence_id");

-- CreateIndex
CREATE INDEX "evidence_links_org_id_product_id_idx" ON "evidence_links"("org_id", "product_id");

-- CreateIndex
CREATE INDEX "evidence_links_org_id_asset_id_idx" ON "evidence_links"("org_id", "asset_id");

-- CreateIndex
CREATE INDEX "evidence_links_org_id_lot_id_idx" ON "evidence_links"("org_id", "lot_id");

-- CreateIndex
CREATE INDEX "evidence_links_org_id_place_id_idx" ON "evidence_links"("org_id", "place_id");

-- CreateIndex
CREATE INDEX "evidence_links_org_id_movement_id_idx" ON "evidence_links"("org_id", "movement_id");

-- AddForeignKey
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_storage_object_id_org_id_fkey" FOREIGN KEY ("storage_object_id", "org_id") REFERENCES "storage_objects"("id", "org_id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "evidence_links" ADD CONSTRAINT "evidence_links_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence_links" ADD CONSTRAINT "evidence_links_org_id_evidence_id_fkey" FOREIGN KEY ("org_id", "evidence_id") REFERENCES "evidence"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "evidence_links" ADD CONSTRAINT "evidence_links_org_id_product_id_fkey" FOREIGN KEY ("org_id", "product_id") REFERENCES "products"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "evidence_links" ADD CONSTRAINT "evidence_links_org_id_asset_id_fkey" FOREIGN KEY ("org_id", "asset_id") REFERENCES "assets"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "evidence_links" ADD CONSTRAINT "evidence_links_org_id_lot_id_fkey" FOREIGN KEY ("org_id", "lot_id") REFERENCES "stock_lots"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "evidence_links" ADD CONSTRAINT "evidence_links_org_id_place_id_fkey" FOREIGN KEY ("org_id", "place_id") REFERENCES "places"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "evidence_links" ADD CONSTRAINT "evidence_links_org_id_movement_id_fkey" FOREIGN KEY ("org_id", "movement_id") REFERENCES "inventory_movements"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- By hand: what Prisma cannot express.

ALTER TABLE "evidence" ADD CONSTRAINT "evidence_kind_check" CHECK ("kind" IN ('photo', 'invoice', 'manual', 'warranty', 'other'));
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$');
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_size_bytes_check" CHECK ("size_bytes" > 0);
ALTER TABLE "evidence_links" ADD CONSTRAINT "evidence_links_one_target_check" CHECK (num_nonnulls("product_id", "asset_id", "lot_id", "place_id", "movement_id") = 1);
ALTER TABLE "evidence_links" ADD CONSTRAINT "evidence_links_page_check" CHECK ("page" > 0);
ALTER TABLE "evidence_links" ADD CONSTRAINT "evidence_links_region_check" CHECK (jsonb_typeof("region") = 'object');
-- A movement has no main picture.
ALTER TABLE "evidence_links" ADD CONSTRAINT "evidence_links_main_item_check" CHECK (NOT "is_main" OR "movement_id" IS NULL);

-- At most one main picture per item.
CREATE UNIQUE INDEX "evidence_links_main_product_key" ON "evidence_links"("org_id", "product_id") WHERE "is_main" AND "product_id" IS NOT NULL;
CREATE UNIQUE INDEX "evidence_links_main_asset_key" ON "evidence_links"("org_id", "asset_id") WHERE "is_main" AND "asset_id" IS NOT NULL;
CREATE UNIQUE INDEX "evidence_links_main_lot_key" ON "evidence_links"("org_id", "lot_id") WHERE "is_main" AND "lot_id" IS NOT NULL;
CREATE UNIQUE INDEX "evidence_links_main_place_key" ON "evidence_links"("org_id", "place_id") WHERE "is_main" AND "place_id" IS NOT NULL;

-- Row-level security: a household sees and writes only its own rows.
ALTER TABLE "evidence" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "evidence" FORCE ROW LEVEL SECURITY;
CREATE POLICY "evidence_org_isolation" ON "evidence"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "evidence_links" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "evidence_links" FORCE ROW LEVEL SECURITY;
CREATE POLICY "evidence_links_org_isolation" ON "evidence_links"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');
