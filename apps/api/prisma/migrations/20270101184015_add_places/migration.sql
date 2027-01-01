-- CreateTable
CREATE TABLE "properties" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "time_zone" VARCHAR(64) NOT NULL DEFAULT 'UTC',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "properties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "places" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "parent_id" UUID,
    "name" VARCHAR(120) NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ,
    "label_code" VARCHAR(16) NOT NULL,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "places_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "properties_org_id_id_key" ON "properties"("org_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "places_label_code_key" ON "places"("label_code");

-- CreateIndex
CREATE INDEX "places_org_id_property_id_parent_id_idx" ON "places"("org_id", "property_id", "parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "places_org_id_id_key" ON "places"("org_id", "id");

-- AddForeignKey
ALTER TABLE "properties" ADD CONSTRAINT "properties_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "properties" ADD CONSTRAINT "properties_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "places" ADD CONSTRAINT "places_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "places" ADD CONSTRAINT "places_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "places" ADD CONSTRAINT "places_org_id_property_id_fkey" FOREIGN KEY ("org_id", "property_id") REFERENCES "properties"("org_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "places" ADD CONSTRAINT "places_org_id_parent_id_fkey" FOREIGN KEY ("org_id", "parent_id") REFERENCES "places"("org_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- By hand: what Prisma cannot express.

-- The kinds the API accepts, and no place inside itself.
ALTER TABLE "properties" ADD CONSTRAINT "properties_kind_check" CHECK ("kind" IN ('home', 'cabin', 'storage', 'other'));
ALTER TABLE "places" ADD CONSTRAINT "places_kind_check" CHECK ("kind" IN ('room', 'furniture', 'shelf', 'container', 'outdoor', 'other'));
ALTER TABLE "places" ADD CONSTRAINT "places_not_own_parent_check" CHECK ("parent_id" IS DISTINCT FROM "id");

-- Names are unique among siblings, ignoring case; top-level places (no parent) are siblings too.
CREATE UNIQUE INDEX "places_sibling_name_key" ON "places" ("org_id", "property_id", "parent_id", lower("name")) NULLS NOT DISTINCT;

-- Row-level security: a household sees and writes only its own rows.
ALTER TABLE "properties" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "properties" FORCE ROW LEVEL SECURITY;
CREATE POLICY "properties_org_isolation" ON "properties"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');

ALTER TABLE "places" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "places" FORCE ROW LEVEL SECURITY;
CREATE POLICY "places_org_isolation" ON "places"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');
