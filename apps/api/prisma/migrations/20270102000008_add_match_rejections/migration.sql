-- CreateTable
CREATE TABLE "match_rejections" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "proposal_id" UUID NOT NULL,
    "thing_key" VARCHAR(300) NOT NULL,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "match_rejections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "match_rejections_org_id_thing_key_idx" ON "match_rejections"("org_id", "thing_key");

-- CreateIndex
CREATE INDEX "match_rejections_org_id_proposal_id_idx" ON "match_rejections"("org_id", "proposal_id");

-- CreateIndex
CREATE UNIQUE INDEX "match_rejections_org_id_product_id_thing_key_key" ON "match_rejections"("org_id", "product_id", "thing_key");

-- AddForeignKey
ALTER TABLE "match_rejections" ADD CONSTRAINT "match_rejections_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_rejections" ADD CONSTRAINT "match_rejections_org_id_product_id_fkey" FOREIGN KEY ("org_id", "product_id") REFERENCES "products"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "match_rejections" ADD CONSTRAINT "match_rejections_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Row-level security: a household sees and writes only its own rows.
ALTER TABLE "match_rejections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "match_rejections" FORCE ROW LEVEL SECURITY;
CREATE POLICY "match_rejections_org_isolation" ON "match_rejections"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');
