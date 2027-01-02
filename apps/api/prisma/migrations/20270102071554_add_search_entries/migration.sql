-- Trigram search of names. A trusted extension since PostgreSQL 13: the
-- database's owner may create it (docs/runbooks/search.md when it may not).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateTable
CREATE TABLE "search_entries" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "product_id" UUID,
    "asset_id" UUID,
    "title" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL DEFAULT '',
    "codes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "fields" JSONB NOT NULL DEFAULT '[]',
    "stale" BOOLEAN NOT NULL DEFAULT true,
    -- Generated: Prisma cannot express it.
    "tsv" tsvector GENERATED ALWAYS AS (
      to_tsvector('simple'::regconfig, "title" || ' ' || "body") || to_tsvector('english'::regconfig, "title" || ' ' || "body")
    ) STORED,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "search_entries_org_id_stale_idx" ON "search_entries"("org_id", "stale");

-- CreateIndex
CREATE INDEX "search_entries_tsv_idx" ON "search_entries" USING GIN ("tsv");

-- CreateIndex
CREATE INDEX "search_entries_title_idx" ON "search_entries" USING GIN ("title" gin_trgm_ops);

-- CreateIndex
CREATE UNIQUE INDEX "search_entries_org_id_product_id_key" ON "search_entries"("org_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "search_entries_org_id_asset_id_key" ON "search_entries"("org_id", "asset_id");

-- AddForeignKey
ALTER TABLE "search_entries" ADD CONSTRAINT "search_entries_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_entries" ADD CONSTRAINT "search_entries_org_id_product_id_fkey" FOREIGN KEY ("org_id", "product_id") REFERENCES "products"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "search_entries" ADD CONSTRAINT "search_entries_org_id_asset_id_fkey" FOREIGN KEY ("org_id", "asset_id") REFERENCES "assets"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- One entry is one product's or one asset's.
ALTER TABLE "search_entries" ADD CONSTRAINT "search_entries_subject_check" CHECK (num_nonnulls("product_id", "asset_id") = 1);

ALTER TABLE "search_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "search_entries" FORCE ROW LEVEL SECURITY;
CREATE POLICY "search_entries_org_isolation" ON "search_entries"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

-- The index is derived: the transaction that changes a source adds its entry or
-- marks it stale, whoever writes, and the search context fills it afterwards.
-- A stale entry is always updated (never skipped), so that a reindex running at
-- the same time cannot clear the mark of a change it did not see.
CREATE FUNCTION "search_products_changed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO search_entries (id, org_id, product_id) VALUES (gen_random_uuid(), NEW.org_id, NEW.id)
    ON CONFLICT (org_id, product_id) DO UPDATE SET stale = true;
  -- A new product has no asset yet.
  IF TG_OP = 'UPDATE' THEN
    UPDATE search_entries e SET stale = true FROM assets a
      WHERE a.org_id = NEW.org_id AND a.product_id = NEW.id AND e.org_id = a.org_id AND e.asset_id = a.id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER "search_changed" AFTER INSERT OR UPDATE ON "products" FOR EACH ROW EXECUTE FUNCTION "search_products_changed"();

CREATE FUNCTION "search_assets_changed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO search_entries (id, org_id, asset_id) VALUES (gen_random_uuid(), NEW.org_id, NEW.id)
    ON CONFLICT (org_id, asset_id) DO UPDATE SET stale = true;
  RETURN NULL;
END $$;
CREATE TRIGGER "search_changed" AFTER INSERT OR UPDATE ON "assets" FOR EACH ROW EXECUTE FUNCTION "search_assets_changed"();

-- A product's codes, and the places of its lots.
CREATE FUNCTION "search_product_parts_changed"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE part RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN part := OLD; ELSE part := NEW; END IF;
  UPDATE search_entries SET stale = true WHERE org_id = part.org_id AND product_id = part.product_id;
  IF TG_TABLE_NAME = 'product_codes' THEN
    UPDATE search_entries e SET stale = true FROM assets a
      WHERE a.org_id = part.org_id AND a.product_id = part.product_id AND e.org_id = a.org_id AND e.asset_id = a.id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER "search_changed" AFTER INSERT OR UPDATE OR DELETE ON "product_codes" FOR EACH ROW EXECUTE FUNCTION "search_product_parts_changed"();
CREATE TRIGGER "search_changed" AFTER INSERT OR UPDATE OR DELETE ON "stock_lots" FOR EACH ROW EXECUTE FUNCTION "search_product_parts_changed"();

-- A place renamed or moved renames everything inside it.
CREATE FUNCTION "search_places_changed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  WITH RECURSIVE branch AS (
    SELECT id FROM places WHERE org_id = NEW.org_id
      AND CASE WHEN TG_TABLE_NAME = 'places' THEN id = NEW.id ELSE property_id = NEW.id END
    UNION
    SELECT p.id FROM places p JOIN branch b ON p.parent_id = b.id WHERE p.org_id = NEW.org_id
  )
  UPDATE search_entries SET stale = true
    WHERE org_id = NEW.org_id AND (
      asset_id IN (SELECT a.id FROM assets a WHERE a.org_id = NEW.org_id AND a.place_id IN (SELECT id FROM branch))
      OR product_id IN (SELECT l.product_id FROM stock_lots l WHERE l.org_id = NEW.org_id AND l.place_id IN (SELECT id FROM branch)));
  RETURN NULL;
END $$;
CREATE TRIGGER "search_changed" AFTER UPDATE OF "name", "parent_id", "property_id" ON "places" FOR EACH ROW EXECUTE FUNCTION "search_places_changed"();
CREATE TRIGGER "search_changed" AFTER UPDATE OF "name" ON "properties" FOR EACH ROW EXECUTE FUNCTION "search_places_changed"();

-- What is already there gets a stale entry, filled by the first search.
BEGIN;
SELECT set_config('app.rls_bypass', 'on', true);
INSERT INTO search_entries (id, org_id, product_id) SELECT gen_random_uuid(), org_id, id FROM products ON CONFLICT DO NOTHING;
INSERT INTO search_entries (id, org_id, asset_id) SELECT gen_random_uuid(), org_id, id FROM assets ON CONFLICT DO NOTHING;
COMMIT;
