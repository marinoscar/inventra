import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { JOB_SETTLED_EVENT, type JobSettledEvent } from '@marinoscar/platform-api/jobs';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { CAPTURE_IDENTIFY_JOB, CAPTURE_LABEL_JOB, CAPTURE_PLACE_JOB } from './capture.job-types';

const LOOK_JOBS = [CAPTURE_IDENTIFY_JOB, CAPTURE_PLACE_JOB];
const ACTIVE = { in: ['pending', 'running'] } satisfies Prisma.EnumJobStatusFilter;

/**
 * Nothing stays `processing` or `reading` with no job coming. A handler writes
 * its own failures; a timeout on the last attempt, the lease reaper, an admin
 * deleting a queued job or a handler that could not even write leave the record
 * behind. It is failed when the job settles (one row, no other work) and,
 * because a deleted job settles nothing, whenever it is read, retried or
 * changed.
 */
@Injectable()
export class CaptureRecovery {
  private readonly logger = new Logger(CaptureRecovery.name);

  constructor(private readonly prisma: PrismaService) {}

  /** The caller holds the capture's lock. True: it was abandoned and is now `failed`. */
  async failAbandonedCapture(tx: Prisma.TransactionClient, sessionId: string): Promise<boolean> {
    if (await this.hasJob(tx, LOOK_JOBS, sessionId)) return false;
    const { count } = await tx.captureSession.updateMany({
      where: { id: sessionId, status: 'processing' },
      data: { status: 'failed', failureCode: 'IDENTIFY_FAILED', finishedAt: new Date() },
    });
    return count > 0;
  }

  /** The caller holds the capture's lock. */
  async failAbandonedLabel(tx: Prisma.TransactionClient, proposalId: string): Promise<boolean> {
    if (await this.hasJob(tx, [CAPTURE_LABEL_JOB], proposalId)) return false;
    const { count } = await tx.proposal.updateMany({
      where: { id: proposalId, labelReading: 'reading' },
      data: { labelReading: 'failed' },
    });
    return count > 0;
  }

  /**
   * An item read again after its photos changed. The caller holds the capture's
   * lock. `besides`: the job that is giving up, which does not count.
   */
  async failAbandonedPhotoReading(tx: Prisma.TransactionClient, proposalId: string, besides?: string): Promise<boolean> {
    if (await this.hasJob(tx, [CAPTURE_IDENTIFY_JOB], proposalId, besides)) return false;
    const { count } = await tx.proposal.updateMany({
      where: { id: proposalId, photoReading: 'reading' },
      data: { photoReading: 'failed' },
    });
    return count > 0;
  }

  @OnEvent(JOB_SETTLED_EVENT)
  async onJobSettled({ type, succeeded, subjectId, job }: JobSettledEvent): Promise<void> {
    const label = type === CAPTURE_LABEL_JOB;
    if (succeeded || !subjectId || !job.orgId || (!label && !LOOK_JOBS.includes(type))) return;
    const rereading = type === CAPTURE_IDENTIFY_JOB && job.subjectType === 'proposal';
    try {
      await this.prisma.runInOrg(job.orgId, (tx) => {
        if (label) return this.failAbandonedLabel(tx, subjectId);
        return rereading ? this.failAbandonedPhotoReading(tx, subjectId) : this.failAbandonedCapture(tx, subjectId);
      });
    } catch (error) {
      // The next read does it.
      this.logger.warn(`job ${job.id}: recovery failed (${error instanceof Error ? error.name : 'unknown'})`);
    }
  }

  private async hasJob(tx: Prisma.TransactionClient, types: string[], subjectId: string, besides?: string): Promise<boolean> {
    const id = besides ? { not: besides } : undefined;
    return (await tx.job.count({ where: { id, type: { in: types }, subjectId, status: ACTIVE } })) > 0;
  }
}
