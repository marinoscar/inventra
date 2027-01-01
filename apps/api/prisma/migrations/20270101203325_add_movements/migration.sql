-- CreateTable
CREATE TABLE "inventory_movements" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "note" VARCHAR(300),
    "actor_user_id" UUID,
    "via" VARCHAR(8) NOT NULL,
    "idempotency_key" VARCHAR(80) NOT NULL,
    "request_hash" VARCHAR(64) NOT NULL,
    "result" JSONB NOT NULL DEFAULT '{}',
    "undoes_id" UUID,
    "occurred_at" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movement_lines" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "movement_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "lot_id" UUID,
    "asset_id" UUID,
    "delta" DECIMAL(12,3) NOT NULL,
    "from_place_id" UUID,
    "to_place_id" UUID,
    "balance_after" DECIMAL(12,3) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "movement_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inventory_movements_org_id_occurred_at_idx" ON "inventory_movements"("org_id", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_movements_org_id_id_key" ON "inventory_movements"("org_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_movements_org_id_idempotency_key_key" ON "inventory_movements"("org_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_movements_org_id_undoes_id_key" ON "inventory_movements"("org_id", "undoes_id");

-- CreateIndex
CREATE INDEX "movement_lines_org_id_lot_id_idx" ON "movement_lines"("org_id", "lot_id");

-- CreateIndex
CREATE INDEX "movement_lines_org_id_asset_id_idx" ON "movement_lines"("org_id", "asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "movement_lines_org_id_movement_id_position_key" ON "movement_lines"("org_id", "movement_id", "position");

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_org_id_undoes_id_fkey" FOREIGN KEY ("org_id", "undoes_id") REFERENCES "inventory_movements"("org_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "movement_lines" ADD CONSTRAINT "movement_lines_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "movement_lines" ADD CONSTRAINT "movement_lines_org_id_movement_id_fkey" FOREIGN KEY ("org_id", "movement_id") REFERENCES "inventory_movements"("org_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "movement_lines" ADD CONSTRAINT "movement_lines_org_id_lot_id_fkey" FOREIGN KEY ("org_id", "lot_id") REFERENCES "stock_lots"("org_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "movement_lines" ADD CONSTRAINT "movement_lines_org_id_asset_id_fkey" FOREIGN KEY ("org_id", "asset_id") REFERENCES "assets"("org_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- By hand: what Prisma cannot express.

ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_kind_check" CHECK ("kind" IN ('receive', 'use', 'move', 'adjust', 'dispose'));
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_via_check" CHECK ("via" IN ('web', 'cli', 'capture', 'ask', 'mcp'));
ALTER TABLE "movement_lines" ADD CONSTRAINT "movement_lines_one_subject_check" CHECK (num_nonnulls("lot_id", "asset_id") = 1);
ALTER TABLE "movement_lines" ADD CONSTRAINT "movement_lines_balance_after_check" CHECK ("balance_after" >= 0);

-- Row-level security: a household sees and writes only its own rows.
ALTER TABLE "inventory_movements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_movements" FORCE ROW LEVEL SECURITY;
CREATE POLICY "inventory_movements_org_isolation" ON "inventory_movements"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "movement_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "movement_lines" FORCE ROW LEVEL SECURITY;
CREATE POLICY "movement_lines_org_isolation" ON "movement_lines"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

-- History is append-only. Two exceptions:
--   DELETE while app.rls_bypass is on: how the platform purges a household.
--   An UPDATE that only turns actor_user_id into null: the foreign key, when a
--   person's account is deleted.
CREATE FUNCTION "inventory_history_is_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.rls_bypass', true) = 'on' THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'inventory_movements' THEN
    IF OLD."actor_user_id" IS NOT NULL AND NEW."actor_user_id" IS NULL
       AND to_jsonb(NEW) - 'actor_user_id' = to_jsonb(OLD) - 'actor_user_id' THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'inventory history is append-only';
END
$$;

CREATE TRIGGER "inventory_movements_append_only" BEFORE UPDATE OR DELETE ON "inventory_movements"
  FOR EACH ROW EXECUTE FUNCTION "inventory_history_is_append_only"();
CREATE TRIGGER "movement_lines_append_only" BEFORE UPDATE OR DELETE ON "movement_lines"
  FOR EACH ROW EXECUTE FUNCTION "inventory_history_is_append_only"();

-- Opening balances: one `receive` for each lot that exists before the ledger.
BEGIN;
SELECT set_config('app.rls_bypass', 'on', true);
INSERT INTO "inventory_movements" ("id", "org_id", "kind", "note", "via", "idempotency_key", "request_hash", "occurred_at")
  SELECT gen_random_uuid(), "org_id", 'receive', 'Opening balance', 'web', 'opening:' || "id", 'opening', "created_at"
  FROM "stock_lots";
INSERT INTO "movement_lines" ("id", "org_id", "movement_id", "position", "lot_id", "delta", "to_place_id", "balance_after")
  SELECT gen_random_uuid(), l."org_id", m."id", 0, l."id", l."quantity", l."place_id", l."quantity"
  FROM "stock_lots" l
  JOIN "inventory_movements" m ON m."org_id" = l."org_id" AND m."idempotency_key" = 'opening:' || l."id";
COMMIT;
