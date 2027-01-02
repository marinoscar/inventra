import { Module } from '@nestjs/common';

import './alerts.settings';
import { AlertsController } from './alerts.controller';
import { StockAlertsHandler, StockAlertsTask } from './alerts.job';
import { AlertsService } from './alerts.service';

/**
 * Tells the household before something expires or runs out, once.
 *
 * Owns:
 * - Stock alert: one lot that expires or expired, or one product below its
 *   `keep_at_least`. Open until it no longer applies; dismissing only hides it.
 *
 * Rules:
 * - Reads lots, products and properties; writes none of them.
 * - One open alert per thing, kind and threshold. Only a new one is told.
 * - "Today" is the property's; things with no place, and what runs low, follow
 *   the first property.
 * - Notifications go after the commit, and a failed one is not repeated.
 *
 * - `GET /api/alerts`, `POST /api/alerts/:id/dismiss`; job `stock.alerts`.
 *
 * Status: built (issue #27).
 */
@Module({
  controllers: [AlertsController],
  providers: [AlertsService, StockAlertsHandler, StockAlertsTask],
})
export class AlertsModule {}
