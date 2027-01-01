-- CreateTable
CREATE TABLE "capture_sessions" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "user_id" UUID,
    "purpose" VARCHAR(5) NOT NULL DEFAULT 'items',
    "place_id" UUID,
    "status" VARCHAR(10) NOT NULL DEFAULT 'processing',
    "failure_code" VARCHAR(40),
    "model" VARCHAR(120),
    "cost_usd" DECIMAL(12,6),
    "finished_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "capture_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capture_photos" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "evidence_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "capture_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proposals" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "photo_id" UUID,
    "position" INTEGER NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'ready',
    "name" VARCHAR(200) NOT NULL,
    "description" VARCHAR(2000),
    "looks" VARCHAR(500),
    "used_for" VARCHAR(500),
    "also_called" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "label_text" VARCHAR(1000),
    "brand" VARCHAR(120),
    "model" VARCHAR(120),
    "category_id" VARCHAR(40),
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "extra_details" JSONB NOT NULL DEFAULT '[]',
    "quantity" DECIMAL(12,3) NOT NULL DEFAULT 1,
    "count_is_certain" BOOLEAN NOT NULL DEFAULT true,
    "track_as" VARCHAR(5),
    "place_id" UUID,
    "expires_on" DATE,
    "box" JSONB,
    "confidence" DOUBLE PRECISION,
    "match" JSONB,
    "product_id" UUID,
    "question" JSONB,
    "edited_fields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "accept_id" UUID,
    "accepted_product_id" UUID,
    "accepted_lot_id" UUID,
    "accepted_asset_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "accepted_movement_id" UUID,
    "created_product" BOOLEAN NOT NULL DEFAULT false,
    "decided_by_user_id" UUID,
    "decided_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "proposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capture_accepts" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "idempotency_key" VARCHAR(80) NOT NULL,
    "request_hash" VARCHAR(64) NOT NULL,
    "result" JSONB NOT NULL DEFAULT '[]',
    "undone_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "capture_accepts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "capture_sessions_org_id_status_created_at_idx" ON "capture_sessions"("org_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "capture_sessions_org_id_id_key" ON "capture_sessions"("org_id", "id");

-- CreateIndex
CREATE INDEX "capture_photos_org_id_evidence_id_idx" ON "capture_photos"("org_id", "evidence_id");

-- CreateIndex
CREATE UNIQUE INDEX "capture_photos_org_id_id_key" ON "capture_photos"("org_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "capture_photos_org_id_session_id_position_key" ON "capture_photos"("org_id", "session_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "capture_photos_org_id_session_id_evidence_id_key" ON "capture_photos"("org_id", "session_id", "evidence_id");

-- CreateIndex
CREATE INDEX "proposals_org_id_photo_id_idx" ON "proposals"("org_id", "photo_id");

-- CreateIndex
CREATE INDEX "proposals_org_id_product_id_idx" ON "proposals"("org_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX "proposals_org_id_id_key" ON "proposals"("org_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "proposals_org_id_session_id_position_key" ON "proposals"("org_id", "session_id", "position");

-- CreateIndex
CREATE INDEX "capture_accepts_org_id_session_id_idx" ON "capture_accepts"("org_id", "session_id");

-- CreateIndex
CREATE UNIQUE INDEX "capture_accepts_org_id_id_key" ON "capture_accepts"("org_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "capture_accepts_org_id_idempotency_key_key" ON "capture_accepts"("org_id", "idempotency_key");

-- AddForeignKey
ALTER TABLE "capture_sessions" ADD CONSTRAINT "capture_sessions_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capture_sessions" ADD CONSTRAINT "capture_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capture_photos" ADD CONSTRAINT "capture_photos_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capture_photos" ADD CONSTRAINT "capture_photos_org_id_session_id_fkey" FOREIGN KEY ("org_id", "session_id") REFERENCES "capture_sessions"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "capture_photos" ADD CONSTRAINT "capture_photos_org_id_evidence_id_fkey" FOREIGN KEY ("org_id", "evidence_id") REFERENCES "evidence"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_org_id_session_id_fkey" FOREIGN KEY ("org_id", "session_id") REFERENCES "capture_sessions"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_org_id_photo_id_fkey" FOREIGN KEY ("org_id", "photo_id") REFERENCES "capture_photos"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_org_id_product_id_fkey" FOREIGN KEY ("org_id", "product_id") REFERENCES "products"("org_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_decided_by_user_id_fkey" FOREIGN KEY ("decided_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capture_accepts" ADD CONSTRAINT "capture_accepts_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capture_accepts" ADD CONSTRAINT "capture_accepts_org_id_session_id_fkey" FOREIGN KEY ("org_id", "session_id") REFERENCES "capture_sessions"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- By hand: what Prisma cannot express.

ALTER TABLE "capture_sessions" ADD CONSTRAINT "capture_sessions_status_check" CHECK ("status" IN ('processing', 'ready', 'done', 'failed'));
ALTER TABLE "capture_sessions" ADD CONSTRAINT "capture_sessions_purpose_check" CHECK ("purpose" IN ('items', 'place'));
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_status_check" CHECK ("status" IN ('ready', 'needs_answer', 'accepted', 'rejected'));
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_track_as_check" CHECK ("track_as" IN ('stock', 'asset'));
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_quantity_check" CHECK ("quantity" > 0);
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_confidence_check" CHECK ("confidence" >= 0 AND "confidence" <= 1);

-- Row-level security: a household sees and writes only its own rows.
ALTER TABLE "capture_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "capture_sessions" FORCE ROW LEVEL SECURITY;
CREATE POLICY "capture_sessions_org_isolation" ON "capture_sessions"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "capture_photos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "capture_photos" FORCE ROW LEVEL SECURITY;
CREATE POLICY "capture_photos_org_isolation" ON "capture_photos"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "proposals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "proposals" FORCE ROW LEVEL SECURITY;
CREATE POLICY "proposals_org_isolation" ON "proposals"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "capture_accepts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "capture_accepts" FORCE ROW LEVEL SECURITY;
CREATE POLICY "capture_accepts_org_isolation" ON "capture_accepts"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');
