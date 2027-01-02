-- CreateTable
CREATE TABLE "stock_alerts" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "lot_id" UUID,
    "product_id" UUID,
    "threshold" INTEGER NOT NULL,
    "expires_on" DATE,
    "opened_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ,
    "dismissed_at" TIMESTAMPTZ,

    CONSTRAINT "stock_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_alert_runs" (
    "org_id" UUID NOT NULL,
    "time_zone" VARCHAR(64) NOT NULL,
    "ran_on" DATE NOT NULL,

    CONSTRAINT "stock_alert_runs_pkey" PRIMARY KEY ("org_id","time_zone","ran_on")
);

-- CreateIndex
CREATE INDEX "stock_alerts_org_id_resolved_at_idx" ON "stock_alerts"("org_id", "resolved_at");

-- CreateIndex
CREATE UNIQUE INDEX "stock_alerts_org_id_id_key" ON "stock_alerts"("org_id", "id");

-- AddForeignKey
ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_org_id_lot_id_fkey" FOREIGN KEY ("org_id", "lot_id") REFERENCES "stock_lots"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_org_id_product_id_fkey" FOREIGN KEY ("org_id", "product_id") REFERENCES "products"("org_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "stock_alert_runs" ADD CONSTRAINT "stock_alert_runs_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- By hand: row-level security, the one-open-alert index and the checks.
ALTER TABLE "stock_alerts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_alerts" FORCE ROW LEVEL SECURITY;
CREATE POLICY "stock_alerts_org_isolation" ON "stock_alerts"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');
ALTER TABLE "stock_alert_runs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_alert_runs" FORCE ROW LEVEL SECURITY;
CREATE POLICY "stock_alert_runs_org_isolation" ON "stock_alert_runs"
  USING      ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on')
  WITH CHECK ("org_id" = NULLIF(current_setting('app.org_id', true), '')::uuid
              OR current_setting('app.rls_bypass', true) = 'on');
CREATE UNIQUE INDEX "stock_alerts_open_uniq" ON "stock_alerts" ("org_id", (COALESCE("lot_id", "product_id")), "kind", "threshold") WHERE "resolved_at" IS NULL;
ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_subject_check" CHECK (
  ("kind" = 'low' AND "product_id" IS NOT NULL AND "lot_id" IS NULL)
  OR ("kind" IN ('expiring', 'expired') AND "lot_id" IS NOT NULL AND "product_id" IS NULL));
