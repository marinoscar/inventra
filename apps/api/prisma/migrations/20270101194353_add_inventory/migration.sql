-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" VARCHAR(2000),
    "looks" VARCHAR(500),
    "used_for" VARCHAR(500),
    "also_called" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "label_text" VARCHAR(1000),
    "brand" VARCHAR(120),
    "model" VARCHAR(120),
    "category_id" VARCHAR(40),
    "category_version" INTEGER,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "extra_details" JSONB NOT NULL DEFAULT '[]',
    "unit" VARCHAR(16) NOT NULL DEFAULT 'each',
    "keep_at_least" DECIMAL(12,3),
    "archived_at" TIMESTAMPTZ,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_codes" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "code" VARCHAR(512) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "product_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "name" VARCHAR(200),
    "serial_number" VARCHAR(120),
    "condition" VARCHAR(16) NOT NULL DEFAULT 'working',
    "place_id" UUID,
    "acquired_on" DATE,
    "last_confirmed_at" TIMESTAMPTZ,
    "archived_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "facts" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "product_id" UUID,
    "asset_id" UUID,
    "lot_id" UUID,
    "field" VARCHAR(80) NOT NULL,
    "source" VARCHAR(8) NOT NULL,
    "recorded_by_user_id" UUID,
    "recorded_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "facts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_lots" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "place_id" UUID,
    "quantity" DECIMAL(12,3) NOT NULL,
    "state" VARCHAR(8) NOT NULL DEFAULT 'sealed',
    "opened_on" DATE,
    "expires_on" DATE,
    "acquired_on" DATE,
    "last_confirmed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "stock_lots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "products_org_id_name_idx" ON "products"("org_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "products_org_id_id_key" ON "products"("org_id", "id");

-- CreateIndex
CREATE INDEX "product_codes_org_id_product_id_idx" ON "product_codes"("org_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_codes_org_id_kind_code_key" ON "product_codes"("org_id", "kind", "code");

-- CreateIndex
CREATE INDEX "assets_org_id_product_id_idx" ON "assets"("org_id", "product_id");

-- CreateIndex
CREATE INDEX "assets_org_id_place_id_idx" ON "assets"("org_id", "place_id");

-- CreateIndex
CREATE UNIQUE INDEX "assets_org_id_id_key" ON "assets"("org_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "facts_org_id_product_id_field_key" ON "facts"("org_id", "product_id", "field");

-- CreateIndex
CREATE UNIQUE INDEX "facts_org_id_asset_id_field_key" ON "facts"("org_id", "asset_id", "field");

-- CreateIndex
CREATE UNIQUE INDEX "facts_org_id_lot_id_field_key" ON "facts"("org_id", "lot_id", "field");

-- CreateIndex
CREATE INDEX "stock_lots_org_id_product_id_idx" ON "stock_lots"("org_id", "product_id");

-- CreateIndex
CREATE INDEX "stock_lots_org_id_place_id_idx" ON "stock_lots"("org_id", "place_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_lots_org_id_id_key" ON "stock_lots"("org_id", "id");

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_codes" ADD CONSTRAINT "product_codes_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_codes" ADD CONSTRAINT "product_codes_org_id_product_id_fkey" FOREIGN KEY ("org_id", "product_id") REFERENCES "products"("org_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_org_id_product_id_fkey" FOREIGN KEY ("org_id", "product_id") REFERENCES "products"("org_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_org_id_place_id_fkey" FOREIGN KEY ("org_id", "place_id") REFERENCES "places"("org_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "facts" ADD CONSTRAINT "facts_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "facts" ADD CONSTRAINT "facts_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "facts" ADD CONSTRAINT "facts_org_id_product_id_fkey" FOREIGN KEY ("org_id", "product_id") REFERENCES "products"("org_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "facts" ADD CONSTRAINT "facts_org_id_asset_id_fkey" FOREIGN KEY ("org_id", "asset_id") REFERENCES "assets"("org_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "facts" ADD CONSTRAINT "facts_org_id_lot_id_fkey" FOREIGN KEY ("org_id", "lot_id") REFERENCES "stock_lots"("org_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_org_id_product_id_fkey" FOREIGN KEY ("org_id", "product_id") REFERENCES "products"("org_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_org_id_place_id_fkey" FOREIGN KEY ("org_id", "place_id") REFERENCES "places"("org_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- By hand: what Prisma cannot express.

-- The values the API accepts, no negative amount, and a fact about exactly one record.
ALTER TABLE "products" ADD CONSTRAINT "products_keep_at_least_check" CHECK ("keep_at_least" >= 0);
ALTER TABLE "product_codes" ADD CONSTRAINT "product_codes_kind_check" CHECK ("kind" IN ('ean13', 'upca', 'qr', 'other'));
ALTER TABLE "assets" ADD CONSTRAINT "assets_condition_check" CHECK ("condition" IN ('working', 'needs_repair', 'broken'));
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_quantity_check" CHECK ("quantity" >= 0);
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_state_check" CHECK ("state" IN ('sealed', 'open'));
ALTER TABLE "facts" ADD CONSTRAINT "facts_one_subject_check" CHECK (num_nonnulls("product_id", "asset_id", "lot_id") = 1);
ALTER TABLE "facts" ADD CONSTRAINT "facts_source_check" CHECK ("source" IN ('inferred', 'stated', 'read', 'observed'));

-- Row-level security: a household sees and writes only its own rows.
ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "products" FORCE ROW LEVEL SECURITY;
CREATE POLICY "products_org_isolation" ON "products"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "product_codes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "product_codes" FORCE ROW LEVEL SECURITY;
CREATE POLICY "product_codes_org_isolation" ON "product_codes"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "assets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "assets" FORCE ROW LEVEL SECURITY;
CREATE POLICY "assets_org_isolation" ON "assets"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "stock_lots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_lots" FORCE ROW LEVEL SECURITY;
CREATE POLICY "stock_lots_org_isolation" ON "stock_lots"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "facts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "facts" FORCE ROW LEVEL SECURITY;
CREATE POLICY "facts_org_isolation" ON "facts"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');
