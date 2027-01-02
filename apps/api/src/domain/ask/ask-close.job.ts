import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { JobHandlerRegistry, JobsService, enqueueHousekeepingJob, type Job, type JobHandler } from '@marinoscar/platform-api/jobs';

import { PrismaService } from '../../prisma/prisma.service';

/** The job type. Permanent once jobs of this type exist: never rename it. */
export const ASK_CLOSE_JOB = 'ask.close_stale';
/** Far past the minute an answer may take. */
const STALE_MS = 5 * 60_000;

/** Closes answers a stopped or crashed process left `streaming`. */
@Injectable()
export class AskCloseHandler implements JobHandler, OnModuleInit {
  readonly type = ASK_CLOSE_JOB;
  readonly label = 'Close unfinished answers';
  readonly profile = { maxRuntimeMs: 5 * 60_000, maxAttempts: 3 };
  private readonly logger = new Logger(AskCloseHandler.name);

  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    const where = { status: 'streaming', createdAt: { lt: new Date(Date.now() - STALE_MS) } };
    let closed = 0;
    // One household at a time: row-level security stays on.
    for (const { id } of await this.prisma.organization.findMany({ select: { id: true } })) {
      const { count } = await this.prisma.runInOrg(id, (tx) =>
        tx.message.updateMany({ where, data: { status: 'failed', errorCode: 'ABANDONED' } }),
      );
      closed += count;
    }
    this.logger.log(`job ${job.id}: closed ${closed} unfinished answer(s)`);
  }
}

@Injectable()
export class AskCloseTask {
  private readonly logger = new Logger(AskCloseTask.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly prisma: PrismaService,
  ) {}

  @Cron(CronExpression.EVERY_10_MINUTES)
  async handleCron(): Promise<void> {
    await enqueueHousekeepingJob({ jobs: this.jobs, prisma: this.prisma, logger: this.logger, type: ASK_CLOSE_JOB, what: 'unfinished answers' });
  }
}
