-- AlterTable
ALTER TABLE "evidence_links" ADD COLUMN     "purchase_id" UUID;

-- AlterTable
ALTER TABLE "facts" ADD COLUMN     "purchase_id" UUID;

-- CreateTable
CREATE TABLE "purchases" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "seller" VARCHAR(200),
    "order_number" VARCHAR(80),
    "invoice_number" VARCHAR(80),
    "purchased_on" DATE,
    "currency" VARCHAR(3),
    "total" DECIMAL(12,2),
    "return_by" DATE,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_lines" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "description" VARCHAR(300),
    "quantity" DECIMAL(12,3),
    "unit_price" DECIMAL(12,2),
    "asset_id" UUID,
    "lot_id" UUID,
    "warranty_until" DATE,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "purchase_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seller_return_windows" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "seller_key" VARCHAR(200) NOT NULL,
    "days" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "seller_return_windows_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "purchases_org_id_purchased_on_idx" ON "purchases"("org_id", "purchased_on");

-- CreateIndex
CREATE UNIQUE INDEX "purchases_org_id_id_key" ON "purchases"("org_id", "id");

-- CreateIndex
CREATE INDEX "purchase_lines_org_id_purchase_id_idx" ON "purchase_lines"("org_id", "purchase_id");

-- CreateIndex
CREATE INDEX "purchase_lines_org_id_asset_id_idx" ON "purchase_lines"("org_id", "asset_id");

-- CreateIndex
CREATE INDEX "purchase_lines_org_id_lot_id_idx" ON "purchase_lines"("org_id", "lot_id");

-- CreateIndex
CREATE UNIQUE INDEX "seller_return_windows_org_id_seller_key_key" ON "seller_return_windows"("org_id", "seller_key");

-- CreateIndex
CREATE INDEX "evidence_links_org_id_purchase_id_idx" ON "evidence_links"("org_id", "purchase_id");

-- CreateIndex
CREATE UNIQUE INDEX "facts_org_id_purchase_id_field_key" ON "facts"("org_id", "purchase_id", "field");

-- AddForeignKey
ALTER TABLE "facts" ADD CONSTRAINT "facts_org_id_purchase_id_fkey" FOREIGN KEY ("org_id", "purchase_id") REFERENCES "purchases"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "evidence_links" ADD CONSTRAINT "evidence_links_org_id_purchase_id_fkey" FOREIGN KEY ("org_id", "purchase_id") REFERENCES "purchases"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_lines" ADD CONSTRAINT "purchase_lines_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_lines" ADD CONSTRAINT "purchase_lines_org_id_purchase_id_fkey" FOREIGN KEY ("org_id", "purchase_id") REFERENCES "purchases"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "purchase_lines" ADD CONSTRAINT "purchase_lines_org_id_asset_id_fkey" FOREIGN KEY ("org_id", "asset_id") REFERENCES "assets"("org_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "purchase_lines" ADD CONSTRAINT "purchase_lines_org_id_lot_id_fkey" FOREIGN KEY ("org_id", "lot_id") REFERENCES "stock_lots"("org_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "seller_return_windows" ADD CONSTRAINT "seller_return_windows_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A purchase says at least who, when or which number.
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_identity_check" CHECK (num_nonnulls("seller", "purchased_on", "order_number", "invoice_number") >= 1);
-- The same order of the same seller once per household. Prisma cannot express it.
CREATE UNIQUE INDEX "purchases_order_once" ON "purchases" ("org_id", lower("seller"), lower("order_number"));
ALTER TABLE "purchase_lines" ADD CONSTRAINT "purchase_lines_one_subject_check" CHECK (num_nonnulls("asset_id", "lot_id") <= 1);
ALTER TABLE "seller_return_windows" ADD CONSTRAINT "seller_return_windows_days_check" CHECK ("days" BETWEEN 0 AND 3650);

-- A purchase is one more thing a file can support and a fact can be about.
ALTER TABLE "evidence_links" DROP CONSTRAINT "evidence_links_one_target_check";
ALTER TABLE "evidence_links" ADD CONSTRAINT "evidence_links_one_target_check" CHECK (num_nonnulls("product_id", "asset_id", "lot_id", "place_id", "movement_id", "purchase_id") = 1);
ALTER TABLE "facts" DROP CONSTRAINT "facts_one_subject_check";
ALTER TABLE "facts" ADD CONSTRAINT "facts_one_subject_check" CHECK (num_nonnulls("product_id", "asset_id", "lot_id", "purchase_id") = 1);

ALTER TABLE "purchases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "purchases" FORCE ROW LEVEL SECURITY;
CREATE POLICY "purchases_org_isolation" ON "purchases"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "purchase_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "purchase_lines" FORCE ROW LEVEL SECURITY;
CREATE POLICY "purchase_lines_org_isolation" ON "purchase_lines"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "seller_return_windows" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "seller_return_windows" FORCE ROW LEVEL SECURITY;
CREATE POLICY "seller_return_windows_org_isolation" ON "seller_return_windows"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

-- Search finds by seller, date, price and numbers (#38): a change to a purchase
-- or its lines makes the entries of the things on it stale.
CREATE FUNCTION "search_purchase_lines_changed"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE line RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN line := OLD; ELSE line := NEW; END IF;
  UPDATE search_entries SET stale = true WHERE org_id = line.org_id
    AND (asset_id = line.asset_id OR product_id = (SELECT l.product_id FROM stock_lots l WHERE l.org_id = line.org_id AND l.id = line.lot_id));
  RETURN NULL;
END $$;
CREATE TRIGGER "search_changed" AFTER INSERT OR UPDATE OR DELETE ON "purchase_lines" FOR EACH ROW EXECUTE FUNCTION "search_purchase_lines_changed"();

CREATE FUNCTION "search_purchases_changed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE search_entries e SET stale = true FROM purchase_lines p
    LEFT JOIN stock_lots l ON l.org_id = p.org_id AND l.id = p.lot_id
    WHERE p.org_id = NEW.org_id AND p.purchase_id = NEW.id AND e.org_id = p.org_id
      AND (e.asset_id = p.asset_id OR e.product_id = l.product_id);
  RETURN NULL;
END $$;
CREATE TRIGGER "search_changed" AFTER UPDATE ON "purchases" FOR EACH ROW EXECUTE FUNCTION "search_purchases_changed"();
