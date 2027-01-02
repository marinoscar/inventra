-- CreateTable
CREATE TABLE "item_completions" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "user_id" UUID,
    "product_id" UUID NOT NULL,
    "asset_id" UUID,
    "evidence_ids" UUID[],
    "status" VARCHAR(7) NOT NULL DEFAULT 'waiting',
    "code" VARCHAR(40),
    "result" JSONB,
    "kept" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "model" VARCHAR(120),
    "cost_usd" DECIMAL(12,6),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "item_completions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "item_completions_org_id_product_id_created_at_idx" ON "item_completions"("org_id", "product_id", "created_at");

-- AddForeignKey
ALTER TABLE "item_completions" ADD CONSTRAINT "item_completions_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_completions" ADD CONSTRAINT "item_completions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A household sees only its own completions.
ALTER TABLE "item_completions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "item_completions" FORCE ROW LEVEL SECURITY;
CREATE POLICY "item_completions_org_isolation" ON "item_completions"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');
