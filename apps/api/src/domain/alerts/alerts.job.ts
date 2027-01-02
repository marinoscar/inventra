import { Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { JobHandlerRegistry, JobsService, type Job, type JobHandler } from '@marinoscar/platform-api/jobs';
import { NotificationsService } from '@marinoscar/platform-api/notifications';
import { z } from 'zod';

import { INVENTORY_EXPIRING_EVENT, INVENTORY_LOW_EVENT } from '../../platform/notifications/inventory-alerts.notification';
import { PrismaService } from '../../prisma/prisma.service';
import { AlertsService } from './alerts.service';

/** The job type. Permanent once jobs of this type exist: never rename it. */
export const STOCK_ALERTS_JOB = 'stock.alerts';
const SHOWN = 5;
const payloadSchema = z.object({ orgId: z.uuid() });

/** Checks one household and tells its members what is new, after the alerts are saved. */
@Injectable()
export class StockAlertsHandler implements JobHandler, OnModuleInit {
  readonly type = STOCK_ALERTS_JOB;
  readonly label = 'Check for expiring and low stock';
  readonly profile = { maxRuntimeMs: 5 * 60_000, maxAttempts: 3 };
  private readonly logger = new Logger(StockAlertsHandler.name);

  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly alerts: AlertsService,
    private readonly prisma: PrismaService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    const { orgId } = payloadSchema.parse(job.payload);
    const { days, ...found } = await this.alerts.run(orgId);
    this.logger.log(`job ${job.id}: ${found.expiring.length} expiring, ${found.low.length} low`);
    await this.tell(orgId, INVENTORY_EXPIRING_EVENT, found.expiring, days);
    await this.tell(orgId, INVENTORY_LOW_EVENT, found.low, days);
  }

  /** One message per person, naming at most five. A send that fails is not tried again: the alert stays. */
  private async tell(orgId: string, event: string, all: string[], days: number): Promise<void> {
    if (!all.length || !this.notifications) return;
    const data = { names: all.slice(0, SHOWN), more: Math.max(0, all.length - SHOWN), days };
    const members = await this.prisma.membership.findMany({
      where: { orgId, status: 'active', user: { isActive: true }, role: { rolePermissions: { some: { permission: { name: 'inventory:read' } } } } },
      select: { userId: true },
    });
    for (const { userId } of members) {
      try {
        await this.notifications.notifyNow(event, userId, data);
      } catch (error) {
        this.logger.warn(`notifying failed (${error instanceof Error ? error.name : 'unknown'})`);
      }
    }
  }
}

@Injectable()
export class StockAlertsTask {
  private readonly logger = new Logger(StockAlertsTask.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly prisma: PrismaService,
  ) {}

  /** One job per household; one already waiting for it is enough. */
  @Cron(CronExpression.EVERY_HOUR)
  async handleCron(): Promise<void> {
    for (const { id } of await this.prisma.organization.findMany({ select: { id: true } })) {
      try {
        await this.jobs.enqueue({ type: STOCK_ALERTS_JOB, reason: 'backfill', subjectType: 'organization', subjectId: id, payload: { orgId: id }, orgId: id });
      } catch (error) {
        this.logger.error(`Could not queue the alerts job: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}
